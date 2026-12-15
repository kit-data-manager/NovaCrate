import { PublishError } from "@/lib/publishing/errors"
import { IDataRepository } from "@/lib/publishing/IDataRepository"
import { IRepositoryAuthProvider } from "@/lib/publishing/IRepositoryAuthProvider"
import { IRepositoryMetadataMapper } from "@/lib/publishing/IRepositoryMetadataMapper"
import { IRepositoryTransport, ProgressListener, RepositoryRequest } from "@/lib/publishing/IRepositoryTransport"
import {
    AuthSession,
    AuthValidation,
    CrateSnapshot,
    ExistingPublication,
    MappedValue,
    MetadataConfidence,
    MetadataMappingResult,
    MetadataSource,
    PublicationDraft,
    PublishContext,
    PublishInput,
    PublishResult,
    RepositoryDescriptor,
    RepositoryMetadataIssue,
    RepositoryMetadataSchema,
    RepositoryMetadataValues
} from "@/lib/publishing/types"
import { getEntityDisplayName, toArray } from "@/lib/utils"
import { isDoi, normalizeVersion } from "@/lib/publishing/doi"

export interface EchoCreatorValue {
    readonly name: string
    readonly orcid?: string
    readonly affiliation?: string
}

/**
 * In-memory transport used by the Echo adapter. Records every request/upload
 * so tests can assert on the adapter's traffic without any network.
 */
export class EchoMemoryTransport implements IRepositoryTransport {
    readonly requests: { url: string; method: string }[] = []
    readonly uploads: { url: string; fileName?: string; size: number }[] = []

    async request<T>(request: RepositoryRequest): Promise<T> {
        this.requests.push({ url: request.url, method: request.method })
        return {} as T
    }

    async upload(
        url: string,
        file: Blob,
        options: { onProgress?: ProgressListener }
    ): Promise<void> {
        this.uploads.push({ url, size: file.size })
        options?.onProgress?.({ transferred: 0, total: file.size })
        options?.onProgress?.({ transferred: file.size, total: file.size })
    }
}

class EchoAuthProvider implements IRepositoryAuthProvider {
    readonly repositoryId = "echo"
    readonly methods = ["personal-access-token"] as const
    private session: AuthSession | null = null

    async getSession(): Promise<AuthSession | null> {
        return this.session
    }

    async loginWithToken(token: string): Promise<AuthSession> {
        if (!token || token.trim().length < 4) {
            throw new PublishError("auth", "The Echo token must be at least 4 characters long")
        }
        this.session = {
            repositoryId: this.repositoryId,
            method: "personal-access-token",
            accessToken: token.trim(),
            scopes: [],
            account: {
                id: token.trim().slice(0, 12),
                displayName: `Echo User (${token.trim().slice(0, 4)}…)`
            }
        }
        return this.session
    }

    async validate(session: AuthSession): Promise<AuthValidation> {
        const valid = session.accessToken.length >= 4
        return { valid, account: valid ? session.account : undefined }
    }

    async logout(): Promise<void> {
        this.session = null
    }
}

const ECHO_SCHEMA: RepositoryMetadataSchema = {
    fields: [
        { key: "title", label: "Title", required: true, type: "text" },
        { key: "description", label: "Description", required: true, type: "textarea" },
        { key: "creators", label: "Creators", required: true, type: "creators" },
        { key: "version", label: "Version", required: false, type: "text", defaultValue: "1" },
        { key: "license", label: "License", required: false, type: "text" }
    ]
}

const REQUIRED_FIELDS: Record<string, string> = {
    title: "A title is required to publish this crate",
    description: "A description is required to publish this crate",
    creators: "At least one creator is required to publish this crate"
}

class EchoMetadataMapper implements IRepositoryMetadataMapper {
    readonly schema = ECHO_SCHEMA

    mapCrate(snapshot: CrateSnapshot): MetadataMappingResult {
        const root = snapshot.rootEntity
        const values: Record<string, MappedValue> = {}
        const issues: RepositoryMetadataIssue[] = []

        const title = singleString(root.name)
        values["title"] = mapped(title, title !== null ? "crate" : "default", title !== null ? "exact" : "missing", [
            { entityId: root["@id"], propertyName: "name" }
        ])

        const descriptionSource = root.description !== undefined ? "description" : "abstract"
        const description = singleString(root.description) ?? singleString(root.abstract)
        values["description"] = mapped(
            description,
            description !== null ? "crate" : "default",
            description !== null ? "exact" : "missing",
            [{ entityId: root["@id"], propertyName: descriptionSource }]
        )

        const creators = this.mapCreators(snapshot)
        values["creators"] = mapped(creators, "crate", "derived", [
            { entityId: root["@id"], propertyName: "author" }
        ])

        const version = normalizeVersion(root.version) ?? "1"
        values["version"] = mapped(
            version,
            root.version !== undefined ? "crate" : "default",
            "derived",
            [{ entityId: root["@id"], propertyName: "version" }]
        )

        const license = this.mapLicense(snapshot)
        values["license"] = mapped(
            license,
            license !== null ? "crate" : "default",
            license !== null ? "derived" : "missing",
            [{ entityId: root["@id"], propertyName: "license" }]
        )

        for (const field of this.schema.fields) {
            if (!field.required) continue
            const mappedField = values[field.key]
            if (isEmptyMappedValue(mappedField?.value)) {
                issues.push({
                    field: field.key,
                    severity: "error",
                    message: REQUIRED_FIELDS[field.key] ?? `${field.label} is required`
                })
            }
        }
        if (license === null) {
            issues.push({
                field: "license",
                severity: "warning",
                message:
                    "No license found in the crate. Add one before publishing if the crate must be licensed."
            })
        }

        return { schema: this.schema, values, issues }
    }

    private mapCreators(snapshot: CrateSnapshot): EchoCreatorValue[] {
        const entities = new Map(snapshot.entities.map((entity) => [entity["@id"], entity]))
        const refs = toArray(snapshot.rootEntity.author).filter(isRef)
        return refs.map((ref) => {
            const entity = entities.get(ref["@id"])
            const name = entity ? getEntityDisplayName(entity, false) : ref["@id"]
            return {
                name,
                ...(entity ? { orcid: extractOrcid(entity) } : {}),
                ...(entity ? { affiliation: extractAffiliation(entity) } : {})
            }
        })
    }

    private mapLicense(snapshot: CrateSnapshot): string | null {
        const root = snapshot.rootEntity
        const license = root.license
        if (license === undefined) return null
        if (typeof license === "string") return license
        const refs = toArray(license).filter(isRef)
        if (refs.length === 0) return null
        const entities = new Map(snapshot.entities.map((entity) => [entity["@id"], entity]))
        const entity = entities.get(refs[0]["@id"])
        return entity ? getEntityDisplayName(entity, false) || refs[0]["@id"] : refs[0]["@id"]
    }

    toPayload(values: RepositoryMetadataValues): unknown {
        return {
            title: stringValue(values.title),
            description: stringValue(values.description),
            creators: creatorsValue(values.creators),
            version: stringValue(values.version) ?? "1",
            license: stringValue(values.license)
        }
    }

    validate(values: RepositoryMetadataValues): readonly RepositoryMetadataIssue[] {
        const issues: RepositoryMetadataIssue[] = []
        for (const field of this.schema.fields) {
            if (!field.required) continue
            if (isEmptyMappedValue(values[field.key])) {
                issues.push({
                    field: field.key,
                    severity: "error",
                    message: REQUIRED_FIELDS[field.key] ?? `${field.label} is required`
                })
            }
        }
        return issues
    }
}

interface EchoDraftRecord {
    draft: PublicationDraft
    metadata: RepositoryMetadataValues
    uploaded: boolean
    published: boolean
}

export class EchoRepository implements IDataRepository {
    readonly descriptor: RepositoryDescriptor = {
        id: "echo",
        name: "Echo Repository",
        description:
            "A fake repository for development and testing. It stores drafts in memory and never contacts a server.",
        websiteUrl: "https://example.org/echo",
        documentationUrl: "https://example.org/echo/docs",
        brand: "echo",
        capabilities: {
            drafting: true,
            versioning: "none",
            upload: "archive",
            authMethods: ["personal-access-token"],
            communitySelection: false,
            sandbox: true
        }
    }

    readonly auth = new EchoAuthProvider()
    readonly metadata = new EchoMetadataMapper()
    readonly transport = new EchoMemoryTransport()

    private readonly drafts = new Map<string, EchoDraftRecord>()
    private counter = 0

    async createDraft(input: PublishInput, ctx: PublishContext): Promise<PublicationDraft> {
        this.assertSession(ctx)
        this.counter += 1
        const id = `echo-${this.counter}`
        const draft: PublicationDraft = {
            id,
            url: `https://echo.example.org/drafts/${id}`,
            state: "draft",
            reservedDoi: `10.5072/echo.${id}`,
            metadata: input.metadata,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        }
        this.drafts.set(id, { draft, metadata: input.metadata, uploaded: false, published: false })
        return draft
    }

    async updateDraft(
        draftId: string,
        input: PublishInput,
        ctx: PublishContext
    ): Promise<PublicationDraft> {
        this.assertSession(ctx)
        const record = this.requireDraft(draftId)
        record.metadata = input.metadata
        record.draft = {
            ...record.draft,
            metadata: input.metadata,
            updatedAt: new Date().toISOString()
        }
        return record.draft
    }

    async uploadFiles(
        draftId: string,
        input: PublishInput,
        ctx: PublishContext,
        onProgress: ProgressListener
    ): Promise<void> {
        this.assertSession(ctx)
        const record = this.requireDraft(draftId)
        record.draft = { ...record.draft, state: "uploading", updatedAt: new Date().toISOString() }
        await this.transport.upload(
            `https://echo.example.org/drafts/${draftId}/files`,
            input.upload.archive,
            { onProgress }
        )
        record.uploaded = true
        record.draft = { ...record.draft, state: "uploaded", updatedAt: new Date().toISOString() }
    }

    async publishDraft(draftId: string, ctx: PublishContext): Promise<PublishResult> {
        this.assertSession(ctx)
        const record = this.requireDraft(draftId)
        record.published = true
        record.draft = { ...record.draft, state: "published", updatedAt: new Date().toISOString() }
        const version = String(record.metadata.version ?? "1")
        return {
            repositoryId: this.descriptor.id,
            recordId: draftId,
            doi: record.draft.reservedDoi,
            recordUrl: `https://echo.example.org/records/${draftId}`,
            version,
            publishedAt: new Date().toISOString()
        }
    }

    async discardDraft(draftId: string, ctx: PublishContext): Promise<void> {
        this.assertSession(ctx)
        this.drafts.delete(draftId)
    }

    async getDraft(draftId: string, ctx: PublishContext): Promise<PublicationDraft | null> {
        this.assertSession(ctx)
        return this.drafts.get(draftId)?.draft ?? null
    }

    async resolvePublication(
        identifier: string,
        ctx: PublishContext
    ): Promise<ExistingPublication | null> {
        this.assertSession(ctx)
        const normalized = identifier.toLowerCase()
        for (const record of this.drafts.values()) {
            if (!record.published) continue
            if (record.draft.reservedDoi?.toLowerCase() === normalized) {
                return {
                    repositoryId: this.descriptor.id,
                    identifier,
                    recordId: record.draft.id,
                    recordUrl: `https://echo.example.org/records/${record.draft.id}`,
                    doi: record.draft.reservedDoi
                }
            }
        }
        return null
    }

    private requireDraft(draftId: string): EchoDraftRecord {
        const record = this.drafts.get(draftId)
        if (!record) {
            throw new PublishError("not-found", `Draft ${draftId} does not exist on the Echo repository`)
        }
        return record
    }

    private assertSession(ctx: PublishContext): void {
        if (!ctx.session || !ctx.session.accessToken) {
            throw new PublishError("auth", "Echo repository requires an authenticated session")
        }
    }
}

export function createEchoRepository(): EchoRepository {
    return new EchoRepository()
}

function singleString(value: EntityPropertyTypes | undefined): string | null {
    if (value === undefined) return null
    if (typeof value === "string") return value.trim() || null
    if (Array.isArray(value)) {
        const strings = value.filter((entry): entry is string => typeof entry === "string")
        return strings.length === 1 ? strings[0].trim() || null : null
    }
    return null
}

function mapped(
    value: unknown,
    source: MetadataSource,
    confidence: MetadataConfidence,
    crateLocations: readonly { entityId: string; propertyName: string; propertyIndex?: number }[]
): MappedValue {
    return {
        value,
        source,
        confidence,
        ...(crateLocations.length > 0 ? { crateLocations } : {})
    }
}

function isEmptyMappedValue(value: unknown): boolean {
    if (value === undefined || value === null) return true
    if (typeof value === "string") return value.trim().length === 0
    if (Array.isArray(value)) return value.length === 0
    return false
}

function stringValue(value: unknown): string | undefined {
    if (typeof value === "string" && value.trim()) return value.trim()
    if (Array.isArray(value)) {
        const strings = value.filter((entry): entry is string => typeof entry === "string")
        if (strings.length > 0) return strings[0]
    }
    return undefined
}

function creatorsValue(value: unknown): EchoCreatorValue[] {
    if (!Array.isArray(value)) return []
    return value
        .filter((entry): entry is string | EchoCreatorValue => typeof entry === "string" || (typeof entry === "object" && entry !== null))
        .map((entry) => {
            if (typeof entry === "string") return { name: entry }
            return {
                name: String(entry.name ?? ""),
                ...(entry.orcid ? { orcid: entry.orcid } : {}),
                ...(entry.affiliation ? { affiliation: entry.affiliation } : {})
            }
        })
        .filter((entry) => entry.name.trim().length > 0)
}

function isRef(value: EntitySinglePropertyTypes): value is IReference {
    return typeof value === "object" && "@id" in value
}

function extractOrcid(entity: IEntity): string | undefined {
    const values = toArray(entity.identifier)
    for (const value of values) {
        if (typeof value !== "string") continue
        if (isDoi(value)) continue
        if (isOrcid(value)) return value
    }
    const sameAs = toArray(entity.sameAs)
    for (const value of sameAs) {
        if (typeof value === "string" && isOrcid(value)) return value
        if (typeof value === "object" && "@id" in value && isOrcid(value["@id"])) return value["@id"]
    }
    return undefined
}

function isOrcid(value: string): boolean {
    return /orcid\.org\/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/i.test(value) || /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/i.test(value)
}

function extractAffiliation(entity: IEntity): string | undefined {
    const affiliations = toArray(entity.affiliation).filter(isRef)
    if (affiliations.length === 0) return undefined
    return affiliations[0]["@id"]
}
