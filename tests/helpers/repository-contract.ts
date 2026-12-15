import { IDataRepository } from "@/lib/publishing/IDataRepository"
import { AuthSession, PublishInput, RepositoryMetadataValues } from "@/lib/publishing/types"

/**
 * Reusable contract suite that every repository adapter must pass
 * (architecture plan §12.3). The first real adapter (Zenodo, Phase 1) is
 * registered here automatically by calling this suite from its own test file.
 *
 * This file lives outside `tests/unit/` so Jest does not treat it as a test
 * suite itself; adapter tests call {@link describeRepositoryContract}.
 *
 * The suite never requires real credentials or network — `makeSession` and
 * `makeInput` provide fakes; adapters must behave against them.
 */
export function describeRepositoryContract(
    name: string,
    createRepository: () => IDataRepository,
    makeSession: () => AuthSession,
    makeInput: (values?: RepositoryMetadataValues) => PublishInput
) {
    describe(`${name} (contract)`, () => {
        let repository: IDataRepository

        beforeEach(() => {
            repository = createRepository()
        })

        it("has a descriptor with a unique id and capabilities", () => {
            expect(repository.descriptor.id).toBeTruthy()
            expect(repository.descriptor.name).toBeTruthy()
            expect(repository.descriptor.capabilities).toBeDefined()
            expect(repository.descriptor.capabilities.authMethods.length).toBeGreaterThan(0)
        })

        it("exposes an auth provider and a metadata mapper", () => {
            expect(repository.auth.repositoryId).toBe(repository.descriptor.id)
            expect(repository.metadata.schema.fields.length).toBeGreaterThan(0)
        })

        it("rejects remote writes without an authenticated session", async () => {
            const ctx = {
                repository: repository.descriptor,
                session: {} as AuthSession,
                transport: repository.transport
            }
            await expect(repository.createDraft(makeInput(), ctx as never)).rejects.toMatchObject({
                kind: "auth"
            })
        })

        it("can report metadata issues before uploading", () => {
            const issues = repository.metadata.validate({})
            const blocking = issues.filter((issue) => issue.severity === "error")
            expect(blocking.length).toBeGreaterThan(0)
        })

        it("creates and discards an unpublished draft", async () => {
            const ctx = {
                repository: repository.descriptor,
                session: makeSession(),
                transport: repository.transport
            }
            const draft = await repository.createDraft(makeInput(), ctx)
            expect(draft.id).toBeTruthy()
            await expect(repository.discardDraft(draft.id, ctx)).resolves.toBeUndefined()
            if (repository.getDraft) {
                await expect(repository.getDraft(draft.id, ctx)).resolves.toBeNull()
            }
        })

        it("publishes a draft and returns a record id (with DOI when supported)", async () => {
            const ctx = {
                repository: repository.descriptor,
                session: makeSession(),
                transport: repository.transport
            }
            const draft = await repository.createDraft(makeInput(), ctx)
            await repository.uploadFiles(draft.id, makeInput(), ctx, () => {})
            const result = await repository.publishDraft(draft.id, ctx)
            expect(result.recordId).toBeTruthy()
            expect(result.version).toBeTruthy()
            if (repository.descriptor.capabilities.sandbox) {
                expect(result.doi).toBeTruthy()
            }
        })

        it("never returns success without a repository record id", async () => {
            const ctx = {
                repository: repository.descriptor,
                session: makeSession(),
                transport: repository.transport
            }
            const draft = await repository.createDraft(makeInput(), ctx)
            await repository.uploadFiles(draft.id, makeInput(), ctx, () => {})
            const result = await repository.publishDraft(draft.id, ctx)
            expect(result.recordId).toBeTruthy()
        })
    })
}
