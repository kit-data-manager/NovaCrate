import { PublishingService } from "@/lib/publishing/PublishingService"
import { RepositoryRegistry } from "@/lib/publishing/RepositoryRegistry"
import { createEchoRepository } from "@/lib/publishing/repositories/echo/EchoRepository"
import { PublishError } from "@/lib/publishing/errors"
import {
    AuthSession,
    ICratePublishSource,
    PublishResult,
    PublishSessionRecord,
    PublishingAuthStore,
    PublishSessionStore
} from "@/lib/publishing/types"

function makeSession(): AuthSession {
    return {
        repositoryId: "echo",
        method: "personal-access-token",
        accessToken: "echo-token-1234",
        scopes: [],
        account: { id: "echo-user", displayName: "Echo User" }
    }
}

function makeAuthStore() {
    const sessions = new Map<string, AuthSession>()
    const store: PublishingAuthStore = {
        getSession: (repositoryId) => sessions.get(repositoryId),
        setSession: (session) => sessions.set(session.repositoryId, session),
        clearSession: (repositoryId) => sessions.delete(repositoryId),
        clearAll: () => sessions.clear()
    }
    return { store, sessions }
}

function makeSessionStore() {
    const records = new Map<string, PublishSessionRecord>()
    const store: PublishSessionStore = {
        load: (crateId) => records.get(crateId),
        save: (record) => records.set(record.crateId, record),
        clear: (crateId) => records.delete(crateId)
    }
    return { store, records }
}

function makeSource() {
    const calls = {
        snapshot: 0,
        archive: 0,
        savePending: 0,
        ensureVersion: 0,
        applyResult: 0
    }
    const rootEntity: IEntity = {
        "@id": "./",
        "@type": "Dataset",
        name: "Test crate",
        description: "A test description"
    }
    const source: ICratePublishSource = {
        crateId: "crate-1",
        getSnapshot: jest.fn(async () => {
            calls.snapshot++
            return {
                crateId: "crate-1",
                metadata: { "@context": "https://w3id.org/ro/crate/1.1/context", "@graph": [] },
                rawMetadata: "{}",
                rootEntity,
                entities: [rootEntity],
                specification: "v1.1.3",
                profiles: [],
                files: [{ path: "data.csv", size: 10 }],
                totalSize: 10
            }
        }),
        getArchive: jest.fn(async () => {
            calls.archive++
            return new Blob(["zip"], { type: "application/zip" })
        }),
        savePendingChanges: jest.fn(async () => {
            calls.savePending++
        }),
        ensureVersion: jest.fn(async (version: string) => {
            calls.ensureVersion++
            rootEntity.version = version
        }),
        applyPublishResult: jest.fn(async (result: PublishResult) => {
            calls.applyResult++
        })
    }
    return { source, calls, rootEntity }
}

function setup(overrides: { failWriteBack?: boolean } = {}) {
    const { source, calls, rootEntity } = makeSource()
    const { store: authStore } = makeAuthStore()
    const { store: sessionStore, records } = makeSessionStore()
    const repository = createEchoRepository()
    if (overrides.failWriteBack) {
        ;(source.applyPublishResult as jest.Mock).mockRejectedValueOnce(
            new Error("storage write failed")
        )
    }
    const registry = new RepositoryRegistry([repository])
    const service = new PublishingService(source, registry, authStore, sessionStore)
    return { service, source, calls, rootEntity, authStore, sessionStore, records, repository }
}

describe("PublishingService", () => {
    it("lists repository descriptors", () => {
        const { service } = setup()
        expect(service.getRepositories().map((descriptor) => descriptor.id)).toEqual(["echo"])
    })

    describe("selection", () => {
        it("moves to repositorySelected when no session exists", async () => {
            const { service } = setup()
            await service.selectRepository("echo")
            expect(service.getState().step).toBe("repositorySelected")
        })

        it("moves to authenticated when a stored session exists", async () => {
            const { service, authStore } = setup()
            authStore.setSession(makeSession())
            await service.selectRepository("echo")
            expect(service.getState().step).toBe("authenticated")
        })

        it("rejects unknown repositories", async () => {
            const { service } = setup()
            await expect(service.selectRepository("nope")).rejects.toMatchObject({
                kind: "repository"
            })
        })
    })

    describe("authentication", () => {
        it("connects with a valid token and stores the session separately", async () => {
            const { service, authStore, sessionStore } = setup()
            await service.selectRepository("echo")
            await service.connectWithToken("echo-token-1234")
            expect(service.getState().step).toBe("authenticated")
            expect(authStore.getSession("echo")?.account?.displayName).toContain("Echo User")

            // Tokens never appear in the publish session store.
            const record = sessionStore.load("crate-1")
            expect(record).toBeUndefined()
            expect(JSON.stringify(authStore.getSession("echo"))).not.toContain("secret")
        })

        it("rejects a too-short token and transitions to error", async () => {
            const { service } = setup()
            await service.selectRepository("echo")
            await expect(service.connectWithToken("abc")).rejects.toMatchObject({ kind: "auth" })
            expect(service.getState().step).toBe("error")
            expect(service.getState().error?.kind).toBe("auth")
        })

        it("disconnect clears the session and returns to selection", async () => {
            const { service, authStore } = setup()
            await service.selectRepository("echo")
            await service.connectWithToken("echo-token-1234")
            await service.disconnect()
            expect(authStore.getSession("echo")).toBeUndefined()
            expect(service.getState().step).toBe("repositorySelected")
        })
    })

    describe("preflight and mapping", () => {
        it("requires authentication before preflight", async () => {
            const { service } = setup()
            await service.selectRepository("echo")
            await expect(service.getPreflight()).rejects.toMatchObject({ kind: "auth" })
        })

        it("returns crate-level preflight information", async () => {
            const { service } = setup()
            await service.selectRepository("echo")
            await service.connectWithToken("echo-token-1234")
            const preflight = await service.getPreflight()
            expect(preflight.version).toBe("1")
            expect(preflight.fileCount).toBe(1)
            expect(preflight.totalSize).toBe(10)
            expect(preflight.hasDoi).toBe(false)
            expect(preflight.snapshot.rootEntity.name).toBe("Test crate")
        })

        it("maps metadata and enters metadataReview", async () => {
            const { service } = setup()
            await service.selectRepository("echo")
            await service.connectWithToken("echo-token-1234")
            const mapping = await service.mapMetadata()
            expect(mapping.values["title"].value).toBe("Test crate")
            expect(mapping.issues.some((issue) => issue.severity === "error")).toBe(true)
            expect(service.getState().step).toBe("metadataReview")
        })

        it("blocks when required metadata is missing", async () => {
            const { service } = setup()
            await service.selectRepository("echo")
            await service.connectWithToken("echo-token-1234")
            await service.mapMetadata()
            await expect(service.createDraft({})).rejects.toMatchObject({ kind: "metadata" })
            expect(service.getState().step).toBe("error")
        })
    })

    describe("draft -> publish", () => {
        it("creates a draft, saves session, and requires a session", async () => {
            const { service, records, source } = setup()
            await service.selectRepository("echo")
            await service.connectWithToken("echo-token-1234")
            const draft = await service.createDraft({
                title: "Test crate",
                description: "A test description",
                creators: [{ name: "Jane Doe" }],
                version: "1"
            })
            expect(draft.id).toMatch(/^echo-/)
            expect(service.getState().step).toBe("draftReady")
            expect(source.ensureVersion).toHaveBeenCalledWith("1")
            const record = records.get("crate-1")
            expect(record?.draftId).toBe(draft.id)
            expect(record?.metadataValues?.title).toBe("Test crate")
            expect(JSON.stringify(record)).not.toContain("echo-token")
        })

        it("publishes the draft and writes the DOI back", async () => {
            const { service, source, records } = setup()
            await service.selectRepository("echo")
            await service.connectWithToken("echo-token-1234")
            await service.createDraft({
                title: "Test crate",
                description: "A test description",
                creators: [{ name: "Jane Doe" }],
                version: "1"
            })
            const result = await service.publishDraft(service.getDraft()!.id)
            expect(result.doi).toMatch(/^10\.5072\/echo\./)
            expect(source.applyPublishResult).toHaveBeenCalledWith(
                expect.objectContaining({ doi: result.doi })
            )
            expect(service.getState().step).toBe("complete")
            const record = records.get("crate-1")
            expect(record?.publishedResult?.doi).toBe(result.doi)
            expect(record?.doiWriteBackPending).toBe(false)
            expect(record?.step).toBe("complete")
        })

        it("keeps the draft upload event recorded by the adapter transport", async () => {
            const { service, repository } = setup()
            await service.selectRepository("echo")
            await service.connectWithToken("echo-token-1234")
            await service.createDraft({
                title: "Test crate",
                description: "A test description",
                creators: [{ name: "Jane Doe" }],
                version: "1"
            })
            await service.publishDraft(service.getDraft()!.id)
            expect(repository.transport.uploads.length).toBe(1)
            const upload = repository.transport.uploads[0]
            expect(upload.size).toBeGreaterThan(0)
        })

        it("never re-publishes when the DOI write-back fails; retry only writes back", async () => {
            const { service, source, records } = setup({ failWriteBack: true })
            await service.selectRepository("echo")
            await service.connectWithToken("echo-token-1234")
            await service.createDraft({
                title: "Test crate",
                description: "A test description",
                creators: [{ name: "Jane Doe" }],
                version: "1"
            })
            const draftId = service.getDraft()!.id
            const result = await service.publishDraft(draftId)

            // Publish succeeded but the local write-back failed.
            expect(service.getState().step).toBe("doiPending")
            const record = records.get("crate-1")
            expect(record?.publishedResult?.doi).toBe(result.doi)
            expect(record?.doiWriteBackPending).toBe(true)

            const publishCallsBefore = (source.applyPublishResult as jest.Mock).mock.calls.length

            // Retry repeats only the local write-back.
            const applyMock = source.applyPublishResult as jest.Mock
            applyMock.mockResolvedValueOnce(undefined)
            await service.retryDoiWriteBack()
            expect(applyMock).toHaveBeenCalledTimes(publishCallsBefore + 1)
            expect(service.getState().step).toBe("complete")
            expect(records.get("crate-1")?.doiWriteBackPending).toBe(false)
        })

        it("discards a draft and returns to metadata review", async () => {
            const { service, repository, records } = setup()
            await service.selectRepository("echo")
            await service.connectWithToken("echo-token-1234")
            await service.createDraft({
                title: "Test crate",
                description: "A test description",
                creators: [{ name: "Jane Doe" }],
                version: "1"
            })
            const draftId = service.getDraft()!.id
            await service.discardDraft(draftId)
            expect(service.getState().step).toBe("metadataReview")
            expect(records.get("crate-1")?.draftId).toBeUndefined()
            await expect(repository.getDraft!(draftId, {
                repository: repository.descriptor,
                session: makeSession(),
                transport: repository.transport
            })).resolves.toBeNull()
        })
    })

    describe("recovery", () => {
        it("resumes an existing draft after reload", async () => {
            const { source } = makeSource()
            const authStore = makeAuthStore().store
            const repository = createEchoRepository()
            const registry = new RepositoryRegistry([repository])
            const sessionStore = makeSessionStore().store

            // First session creates the draft.
            const first = new PublishingService(source, registry, authStore, sessionStore)
            await first.selectRepository("echo")
            await first.connectWithToken("echo-token-1234")
            await first.createDraft({
                title: "Test crate",
                description: "A test description",
                creators: [{ name: "Jane Doe" }],
                version: "1"
            })
            const draftId = first.getDraft()!.id

            // Reload: same repository + auth, fresh service and session store
            // pre-populated from the persisted record.
            const reloadedStore = makeSessionStore()
            reloadedStore.store.save(
                structuredClone(sessionStore.load("crate-1")!)
            )
            const second = new PublishingService(source, registry, authStore, reloadedStore.store)
            const resume = await second.resume()
            expect(resume).not.toBeNull()
            expect(resume?.record.draftId).toBe(draftId)
            expect(resume?.draft?.id).toBe(draftId)
            expect(second.getState().step).toBe("draftReady")
        })

        it("resumes a pending DOI write-back without re-publishing", async () => {
            const { service, authStore, sessionStore } = setup()
            authStore.setSession(makeSession())
            sessionStore.save({
                crateId: "crate-1",
                repositoryId: "echo",
                step: "doiPending",
                version: "1",
                publishedResult: {
                    repositoryId: "echo",
                    recordId: "echo-1",
                    doi: "10.5072/echo.echo-1",
                    recordUrl: "https://echo.example.org/records/echo-1",
                    version: "1",
                    publishedAt: new Date().toISOString()
                },
                doiWriteBackPending: true,
                updatedAt: new Date().toISOString()
            })
            await service.resume()
            expect(service.getState().step).toBe("doiPending")
            expect(service.getPublishResult()?.doi).toBe("10.5072/echo.echo-1")
        })

        it("reset clears the session record", async () => {
            const { service, sessionStore } = setup()
            await service.selectRepository("echo")
            await service.connectWithToken("echo-token-1234")
            await service.createDraft({
                title: "Test crate",
                description: "A test description",
                creators: [{ name: "Jane Doe" }],
                version: "1"
            })
            service.reset()
            expect(sessionStore.load("crate-1")).toBeUndefined()
            expect(service.getState().step).toBe("authenticated")
        })

        it("emits state-changed events", async () => {
            const { service } = setup()
            const steps: string[] = []
            service.events.addEventListener("state-changed", (state) => steps.push(state.step))
            await service.selectRepository("echo")
            await service.connectWithToken("echo-token-1234")
            expect(steps).toContain("authenticating")
            expect(steps).toContain("authenticated")
        })
    })

    it("throws PublishError for missing repository operations", () => {
        const { service } = setup()
        expect(() => service.validateMetadata({})).toThrow(PublishError)
    })
})
