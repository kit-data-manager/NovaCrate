import { Observable } from "@/lib/core/impl/Observable"
import { PublishError } from "./errors"
import { RepositoryRegistry } from "./RepositoryRegistry"
import { IDataRepository } from "./IDataRepository"
import { IRepositoryTransport } from "./IRepositoryTransport"
import { doNothingTransport } from "./transport"
import {
    AuthSession,
    CrateSnapshot,
    ICratePublishSource,
    MetadataMappingResult,
    ProgressListener,
    PublishPreflight,
    PublishProgress,
    PublishResult,
    PublishSessionRecord,
    PublishSessionStore,
    PublishStep,
    PublisherState,
    PublishingAuthStore,
    PublicationDraft,
    RepositoryDescriptor,
    RepositoryMetadataIssue,
    RepositoryMetadataValues,
    ResumeState
} from "./types"
import { getDoiFromIdentifier, normalizeVersion } from "./doi"
import { toArray } from "@/lib/utils"

export type PublishingServiceEvents = {
    "state-changed": (state: PublisherState) => void
    "progress-changed": (progress: PublishProgress) => void
}

/**
 * Orchestrates the publish flow. The service never touches React: it composes
 * the crate source, the repository registry, the auth store, and the session
 * store, and exposes plain async methods plus an {@link Observable} for state
 * and progress. The `usePublishing` hook mirrors events into React.
 *
 * State machine and recovery rules are defined in the architecture plan §5.2
 * and §11. The central invariant: a successful publish response is preserved
 * and never repeated automatically.
 */
export class PublishingService {
    readonly events = new Observable<PublishingServiceEvents>()

    private state: PublisherState = { step: "idle" }
    private repository?: IDataRepository
    private authSession?: AuthSession
    private snapshot?: CrateSnapshot
    private mapping?: MetadataMappingResult
    private metadataValues?: RepositoryMetadataValues
    private version?: string
    private draft?: PublicationDraft
    private publishResult?: PublishResult
    private readonly abortController = new AbortController()

    constructor(
        private readonly source: ICratePublishSource,
        private readonly registry: RepositoryRegistry,
        private readonly authStore: PublishingAuthStore,
        private readonly sessionStore: PublishSessionStore
    ) {}

    getState(): PublisherState {
        return this.state
    }

    getCurrentRepository(): IDataRepository | undefined {
        return this.repository
    }

    getCurrentRepositoryDescriptor(): RepositoryDescriptor | undefined {
        return this.repository?.descriptor
    }

    getRepositories(): RepositoryDescriptor[] {
        return this.registry.getDescriptors()
    }

    getCrateId(): string {
        return this.source.crateId
    }

    getMapping(): MetadataMappingResult | undefined {
        return this.mapping
    }

    getMetadataValues(): RepositoryMetadataValues | undefined {
        return this.metadataValues
    }

    getDraft(): PublicationDraft | undefined {
        return this.draft
    }

    getPublishResult(): PublishResult | undefined {
        return this.publishResult
    }

    dispose(): void {
        this.abortController.abort()
    }

    // ---------------- repository selection ----------------

    async selectRepository(repositoryId: string): Promise<RepositoryDescriptor> {
        const repository = this.registry.get(repositoryId)
        if (!repository) {
            throw new PublishError("repository", `Unknown repository "${repositoryId}"`)
        }
        this.repository = repository
        this.authSession = this.authStore.getSession(repositoryId)
        this.draft = undefined
        this.publishResult = undefined
        this.setStep(this.authSession ? "authenticated" : "repositorySelected")
        return repository.descriptor
    }

    // ---------------- authentication ----------------

    getAuthSession(): AuthSession | undefined {
        return this.authSession
    }

    async ensureAuthenticated(): Promise<AuthSession> {
        const repository = this.requireRepository()
        let session = this.authStore.getSession(repository.descriptor.id)
        if (session && session.expiresAt && session.expiresAt < Date.now() && repository.auth.refresh) {
            try {
                session = await repository.auth.refresh(session)
                this.authStore.setSession(session)
            } catch {
                session = undefined
            }
        }
        if (!session) {
            const error = new PublishError("auth", `Connect your ${repository.descriptor.name} account first`)
            this.setStep("error", error)
            throw error
        }
        this.authSession = session
        return session
    }

    async connectWithToken(token: string): Promise<void> {
        const repository = this.requireRepository()
        if (!repository.auth.loginWithToken) {
            throw new PublishError(
                "auth",
                `${repository.descriptor.name} does not accept personal access tokens`
            )
        }
        this.setStep("authenticating")
        try {
            const session = await repository.auth.loginWithToken(token)
            this.authStore.setSession(session)
            this.authSession = session
            this.setStep("authenticated")
        } catch (e) {
            const error = wrapError(e, { auth: true })
            this.setStep("error", error)
            throw error
        }
    }

    async beginOAuth(): Promise<void> {
        const repository = this.requireRepository()
        if (!repository.auth.beginOAuth) {
            throw new PublishError("auth", `${repository.descriptor.name} does not support OAuth here`)
        }
        this.setStep("authenticating")
        await repository.auth.beginOAuth()
    }

    async completeOAuth(params: URLSearchParams): Promise<void> {
        const repository = this.requireRepository()
        if (!repository.auth.completeOAuth) {
            throw new PublishError("auth", `${repository.descriptor.name} does not support OAuth here`)
        }
        this.setStep("authenticating")
        try {
            const session = await repository.auth.completeOAuth(params)
            this.authStore.setSession(session)
            this.authSession = session
            this.setStep("authenticated")
        } catch (e) {
            const error = wrapError(e, { auth: true })
            this.setStep("error", error)
            throw error
        }
    }

    async disconnect(): Promise<void> {
        const repository = this.requireRepository()
        try {
            await repository.auth.logout()
        } catch {
            // Falling back to clearing the local session is fine.
        }
        this.authStore.clearSession(repository.descriptor.id)
        this.authSession = undefined
        this.setStep("repositorySelected")
    }

    // ---------------- preflight + metadata ----------------

    async getPreflight(): Promise<PublishPreflight> {
        const repository = this.requireRepository()
        this.requireSessionFor(repository)
        const snapshot = await this.source.getSnapshot()
        this.snapshot = snapshot
        const version = normalizeVersion(snapshot.rootEntity.version) ?? "1"
        this.version = version
        return {
            snapshot,
            version,
            fileCount: snapshot.files.length,
            totalSize: snapshot.totalSize,
            hasDoi: getDoiFromIdentifier(snapshot.rootEntity) !== undefined
        }
    }

    async mapMetadata(): Promise<MetadataMappingResult> {
        const repository = this.requireRepository()
        this.requireSessionFor(repository)
        const snapshot = this.snapshot ?? (await this.source.getSnapshot())
        this.snapshot = snapshot
        const mapping = repository.metadata.mapCrate(snapshot)
        this.mapping = mapping
        this.setStep("metadataReview")
        return mapping
    }

    validateMetadata(values: RepositoryMetadataValues): RepositoryMetadataIssue[] {
        return [...this.requireRepository().metadata.validate(values)]
    }

    // ---------------- draft lifecycle ----------------

    async createDraft(values: RepositoryMetadataValues): Promise<PublicationDraft> {
        const repository = this.requireRepository()
        const session = await this.ensureAuthenticated()

        const issues = repository.metadata.validate(values)
        const blocking = issues.filter((issue) => issue.severity === "error")
        if (blocking.length > 0) {
            const error = new PublishError(
                "metadata",
                "Required metadata is missing or invalid",
                blocking
            )
            this.setStep("error", error)
            throw error
        }

        this.setStep("creatingDraft")
        try {
            await this.source.savePendingChanges()
            const version = this.resolveVersion(values)
            await this.source.ensureVersion(version)
            this.metadataValues = values
            this.version = version

            const archive = await this.source.getArchive()
            const input = this.buildInput(values, version, archive)
            const ctx = this.buildContext(repository, session)
            const draft = await repository.createDraft(input, ctx)
            this.draft = draft

            this.saveSession({
                draftId: draft.id,
                draftUrl: draft.url,
                reservedDoi: draft.reservedDoi,
                step: "draftReady",
                version,
                metadataValues: values
            })
            this.setStep("draftReady")
            return draft
        } catch (e) {
            const error = wrapError(e)
            this.setStep("error", error)
            throw error
        }
    }

    async updateDraft(values: RepositoryMetadataValues): Promise<PublicationDraft> {
        const repository = this.requireRepository()
        const session = await this.ensureAuthenticated()
        const draftId = this.draft?.id ?? this.sessionStore.load(this.source.crateId)?.draftId
        if (!draftId) {
            const error = new PublishError("not-found", "No draft exists to update")
            this.setStep("error", error)
            throw error
        }
        const version = this.resolveVersion(values)
        this.metadataValues = values
        this.version = version
        try {
            const archive = await this.source.getArchive()
            const input = this.buildInput(values, version, archive)
            const draft = await repository.updateDraft(draftId, input, this.buildContext(repository, session))
            this.draft = draft
            this.saveSession({ draftId, step: "draftReady", version, metadataValues: values })
            this.setStep("draftReady")
            return draft
        } catch (e) {
            const error = wrapError(e)
            this.setStep("error", error)
            throw error
        }
    }

    async publishDraft(draftId: string): Promise<PublishResult> {
        const repository = this.requireRepository()
        const session = await this.ensureAuthenticated()
        const draft = this.draft ?? (await this.validateExistingDraft(repository, draftId, session))
        if (!draft) {
            const error = new PublishError("not-found", `Draft ${draftId} no longer exists`)
            this.setStep("error", error)
            throw error
        }

        const version = this.version ?? this.resolveVersion(this.metadataValues ?? {})
        const values = this.metadataValues ?? this.sessionStore.load(this.source.crateId)?.metadataValues ?? {}

        this.setStep("publishing")
        try {
            const archive = await this.source.getArchive()
            const input = this.buildInput(values, version, archive)
            const ctx = this.buildContext(repository, session)
            const onProgress: ProgressListener = (progress) => {
                this.events.emit("progress-changed", {
                    phase: "upload",
                    transferred: progress.transferred,
                    total: progress.total,
                    fraction: progress.total > 0 ? progress.transferred / progress.total : 0
                })
            }
            await repository.uploadFiles(draftId, input, ctx, onProgress)

            const result = await repository.publishDraft(draftId, ctx)
            this.publishResult = result

            // Persist the result immediately so a crash between here and the
            // write-back never loses the DOI (§11: preserve publishedResult
            // immediately after a successful publish response).
            this.saveSession({
                draftId,
                step: "published",
                version,
                publishedResult: result
            })
            this.setStep("published")

            try {
                await this.source.applyPublishResult(result)
                this.saveSession({
                    draftId,
                    step: "complete",
                    version,
                    publishedResult: result,
                    doiWriteBackPending: false
                })
                this.setStep("complete")
            } catch (e) {
                const writeBackError = wrapError(e, { writeBack: true })
                this.saveSession({
                    draftId,
                    step: "doiPending",
                    version,
                    publishedResult: result,
                    doiWriteBackPending: true
                })
                this.setStep("doiPending", writeBackError)
            }
            return result
        } catch (e) {
            const error = wrapError(e)
            this.setStep("error", error)
            throw error
        }
    }

    async retryDoiWriteBack(): Promise<void> {
        const result =
            this.publishResult ?? this.sessionStore.load(this.source.crateId)?.publishedResult
        if (!result) {
            const error = new PublishError("write-back", "No publication result to write back")
            this.setStep("error", error)
            throw error
        }
        try {
            await this.source.applyPublishResult(result)
            this.saveSession({
                draftId: this.draft?.id ?? this.sessionStore.load(this.source.crateId)?.draftId,
                step: "complete",
                version: result.version,
                publishedResult: result,
                doiWriteBackPending: false
            })
            this.setStep("complete")
        } catch (e) {
            const error = wrapError(e, { writeBack: true })
            this.setStep("doiPending", error)
            throw error
        }
    }

    async discardDraft(draftId: string): Promise<void> {
        const repository = this.requireRepository()
        const session = await this.ensureAuthenticated()
        try {
            await repository.discardDraft(draftId, this.buildContext(repository, session))
        } catch (e) {
            const error = wrapError(e)
            this.setStep("error", error)
            throw error
        }
        this.draft = undefined
        const previous = this.sessionStore.load(this.source.crateId)
        this.sessionStore.save({
            crateId: this.source.crateId,
            repositoryId: repository.descriptor.id,
            step: "metadataReview",
            version: previous?.version ?? this.version ?? "1",
            updatedAt: new Date().toISOString()
        })
        this.setStep("metadataReview")
    }

    // ---------------- recovery ----------------

    async resume(): Promise<ResumeState | null> {
        const record = this.sessionStore.load(this.source.crateId)
        if (!record) return null

        let draft: PublicationDraft | null = null
        if (record.repositoryId && record.draftId) {
            try {
                await this.selectRepository(record.repositoryId)
            } catch {
                this.setStep("repositorySelected")
                return { record, draft: null }
            }
            const repository = this.repository!
            if (repository.getDraft) {
                try {
                    draft = await repository.getDraft(record.draftId, this.buildContext(repository, await this.ensureAuthenticated()))
                } catch (e) {
                    if (!(e instanceof PublishError && e.kind === "not-found")) {
                        // Transient error — keep the resume information but do not
                        // claim the draft is available.
                        draft = null
                    }
                }
            }
            this.version = record.version
            this.metadataValues = record.metadataValues
            if (draft) {
                this.draft = draft
                this.setStep("draftReady")
            } else if (record.publishedResult && record.doiWriteBackPending) {
                this.publishResult = record.publishedResult
                this.setStep("doiPending")
            } else {
                this.setStep("metadataReview")
            }
            return { record, draft }
        }

        this.version = record.version
        this.metadataValues = record.metadataValues
        if (record.publishedResult && record.doiWriteBackPending) {
            this.publishResult = record.publishedResult
            this.setStep("doiPending")
        } else if (record.publishedResult) {
            this.publishResult = record.publishedResult
            this.setStep("complete")
        } else {
            this.setStep("metadataReview")
        }
        return { record, draft }
    }

    reset(): void {
        this.sessionStore.clear(this.source.crateId)
        this.draft = undefined
        this.publishResult = undefined
        this.metadataValues = undefined
        this.mapping = undefined
        this.snapshot = undefined
        this.setStep(this.authSession ? "authenticated" : "repositorySelected")
    }

    // ---------------- internals ----------------

    private requireRepository(): IDataRepository {
        if (!this.repository) {
            throw new PublishError("repository", "Select a repository first")
        }
        return this.repository
    }

    private requireSessionFor(repository: IDataRepository): AuthSession {
        if (!this.authStore.getSession(repository.descriptor.id)) {
            throw new PublishError("auth", `Connect your ${repository.descriptor.name} account first`)
        }
        return this.authStore.getSession(repository.descriptor.id)!
    }

    private async validateExistingDraft(
        repository: IDataRepository,
        draftId: string,
        session: AuthSession
    ): Promise<PublicationDraft | null> {
        if (!repository.getDraft) return null
        return repository.getDraft(draftId, this.buildContext(repository, session))
    }

    private buildContext(repository: IDataRepository, session: AuthSession) {
        return {
            repository: repository.descriptor,
            session,
            transport: repository.transport ?? doNothingTransport,
            signal: this.abortController.signal
        }
    }

    private buildInput(
        values: RepositoryMetadataValues,
        version: string,
        archive: Blob
    ): {
        metadata: RepositoryMetadataValues
        version: string
        upload: { mode: "archive"; archive: Blob; fileName: string }
    } {
        return {
            metadata: values,
            version,
            upload: {
                mode: "archive",
                archive,
                fileName: this.archiveFileName(version)
            }
        }
    }

    private archiveFileName(version: string): string {
        const name = this.snapshot?.rootEntity
            ? toArray(this.snapshot.rootEntity.name).find((entry): entry is string => typeof entry === "string")
            : undefined
        const base = name ?? this.source.crateId
        const sanitized =
            base.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || this.source.crateId
        return `${sanitized}-v${version}.zip`
    }

    private resolveVersion(values: RepositoryMetadataValues): string {
        const fromValues = normalizeVersion(values.version as EntityPropertyTypes | undefined)
        if (fromValues) return fromValues
        const snapshotVersion = this.snapshot?.rootEntity
            ? normalizeVersion(this.snapshot.rootEntity.version)
            : null
        return snapshotVersion ?? "1"
    }

    private saveSession(fields: Partial<PublishSessionRecord> & { step: PublishStep }): void {
        const previous = this.sessionStore.load(this.source.crateId)
        const record: PublishSessionRecord = {
            crateId: this.source.crateId,
            repositoryId: this.repository?.descriptor.id,
            version: fields.version ?? previous?.version ?? "1",
            ...pickSessionFields(previous ?? {}),
            ...fields,
            updatedAt: new Date().toISOString()
        }
        this.sessionStore.save(record)
    }

    private setStep(step: PublishStep, error?: PublishError): void {
        this.state = {
            step,
            ...(this.repository ? { repositoryId: this.repository.descriptor.id } : {}),
            ...(error ? { error } : {})
        }
        this.events.emit("state-changed", this.state)
    }
}

function pickSessionFields(
    record: Partial<PublishSessionRecord>
): Partial<PublishSessionRecord> {
    return {
        ...(record.draftId !== undefined ? { draftId: record.draftId } : {}),
        ...(record.draftUrl !== undefined ? { draftUrl: record.draftUrl } : {}),
        ...(record.reservedDoi !== undefined ? { reservedDoi: record.reservedDoi } : {}),
        ...(record.metadataValues !== undefined ? { metadataValues: record.metadataValues } : {}),
        ...(record.publishedResult !== undefined ? { publishedResult: record.publishedResult } : {}),
        ...(record.doiWriteBackPending !== undefined
            ? { doiWriteBackPending: record.doiWriteBackPending }
            : {})
    }
}

function wrapError(error: unknown, hints: { auth?: boolean; writeBack?: boolean } = {}): PublishError {
    if (error instanceof PublishError) return error
    if (hints.auth) return new PublishError("auth", "Authentication failed", error)
    if (hints.writeBack) {
        return new PublishError("write-back", "Could not save the publication result to the crate", error)
    }
    if (error instanceof Error && error.name === "AbortError") {
        return new PublishError("cancelled", "Cancelled", error)
    }
    if (error instanceof Error) return new PublishError("unknown", error.message, error)
    return new PublishError("unknown", "Unknown error", error)
}
