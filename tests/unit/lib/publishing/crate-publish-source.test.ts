import { CoreCratePublishSource } from "@/lib/publishing/CratePublishSource"
import { Observable } from "@/lib/core/impl/Observable"
import { ICoreService } from "@/lib/core/ICoreService"
import { ICrateService } from "@/lib/core/persistence/ICrateService"
import { IRepositoryService } from "@/lib/core/persistence/IRepositoryService"
import { PublishError } from "@/lib/publishing/errors"

// ---------------------------------------------------------------- fixtures

const metadataEntity: IEntity = {
    "@id": "ro-crate-metadata.json",
    "@type": "CreativeWork",
    about: { "@id": "./" }
}

const rootEntity: IEntity = {
    "@id": "./",
    "@type": "Dataset",
    name: "Test crate",
    description: "A test description",
    version: "1"
}

const dataEntity: IEntity = {
    "@id": "data.csv",
    "@type": "File",
    name: "data.csv",
    contentSize: "4387"
}

const personEntity: IEntity = {
    "@id": "#jane",
    "@type": "Person",
    name: "Jane Doe"
}

function makeGraph(): IEntity[] {
    return [metadataEntity, rootEntity, dataEntity, personEntity]
}

// ------------------------------------------------------------------ mocks

let mockSpecification: string | undefined
let mockChangedEntities: IEntity[] = []
let mockInitialEntities: Map<string, IEntity> = new Map()

jest.mock("@/lib/state/editor-state", () => ({
    editorState: {
        getState: () => ({
            crateContext: { specification: mockSpecification },
            getChangedEntities: () => mockChangedEntities,
            initialEntities: mockInitialEntities
        })
    }
}))

function makeCore(graph: IEntity[] = makeGraph()): {
    core: ICoreService
    updateEntity: jest.Mock
    addEntity: jest.Mock
} {
    const updateEntity = jest.fn(async (entity: IEntity) => {
        const index = graph.findIndex((entry) => entry["@id"] === entity["@id"])
        if (index >= 0) graph[index] = structuredClone(entity)
    })
    const addEntity = jest.fn(async (entity: IEntity) => {
        graph.push(structuredClone(entity))
    })
    const core = {
        getMetadataService: () => ({
            getEntities: () => graph,
            updateEntity,
            addEntity
        }),
        getProfileService: () => ({
            getProfileHandlers: () => [
                { name: "Test Profile", profileUri: "https://example.com/profile", getIsReady: () => true }
            ]
        })
    } as unknown as ICoreService
    return { core, updateEntity, addEntity }
}

function makeCrateService(rawMetadata = JSON.stringify({ "@graph": makeGraph() })): ICrateService {
    return {
        events: new Observable(),
        getMetadata: jest.fn(async () => rawMetadata),
        setMetadata: jest.fn(),
        getFileService: () => null,
        dispose: jest.fn()
    } as unknown as ICrateService
}

function makeRepositoryService(blob = new Blob(["zip"], { type: "application/zip" })): IRepositoryService {
    return {
        events: new Observable(),
        getCratesList: jest.fn(async () => ["crate-1"]),
        createCrateFromZip: jest.fn(),
        createCrateFromMetadata: jest.fn(),
        deleteCrate: jest.fn(),
        deleteAllCrates: jest.fn(),
        getCrateAs: jest.fn(async (_id: string, format: string) => {
            if (format !== "zip") throw new Error("unexpected format")
            return blob
        }),
        getStorageQuota: jest.fn()
    } as unknown as IRepositoryService
}

beforeEach(() => {
    mockSpecification = undefined
    mockChangedEntities = []
    mockInitialEntities = new Map()
})

// ------------------------------------------------------------------ tests

describe("CoreCratePublishSource", () => {
    it("builds a snapshot with root entity, files, profiles and spec", async () => {
        mockSpecification = "v1.2.0"
        const { core } = makeCore()
        const source = new CoreCratePublishSource({
            core,
            crateId: "crate-1",
            crateService: makeCrateService(),
            repositoryService: makeRepositoryService()
        })
        const snapshot = await source.getSnapshot()
        expect(snapshot.rootEntity.name).toBe("Test crate")
        expect(snapshot.files).toEqual([{ path: "data.csv", size: 4387 }])
        expect(snapshot.totalSize).toBe(4387)
        expect(snapshot.profiles[0].name).toBe("Test Profile")
        expect(snapshot.profiles[0].ready).toBe(true)
        expect(snapshot.specification).toBe("v1.2.0")
        expect(snapshot.crateId).toBe("crate-1")
    })

    it("throws a validation error when no root entity exists", async () => {
        const { core } = makeCore([dataEntity, personEntity])
        const source = new CoreCratePublishSource({
            core,
            crateId: "crate-1",
            crateService: makeCrateService(JSON.stringify({ "@graph": [dataEntity] })),
            repositoryService: makeRepositoryService()
        })
        await expect(source.getSnapshot()).rejects.toMatchObject({ kind: "validation" })
    })

    it("returns the repository archive", async () => {
        const { core } = makeCore()
        const repositoryService = makeRepositoryService()
        const source = new CoreCratePublishSource({
            core,
            crateId: "crate-1",
            crateService: makeCrateService(),
            repositoryService
        })
        const blob = await source.getArchive()
        expect(blob).toBeInstanceOf(Blob)
        expect(repositoryService.getCrateAs).toHaveBeenCalledWith("crate-1", "zip")
    })

    it("throws a repository error when the backend has no repository service path", async () => {
        const { core } = makeCore()
        const source = new CoreCratePublishSource({
            core,
            crateId: "crate-1",
            crateService: makeCrateService(),
            repositoryService: undefined as unknown as IRepositoryService
        })
        await expect(source.getArchive()).rejects.toMatchObject({ kind: "repository" })
    })

    it("saves pending changes through the core metadata service", async () => {
        const { core, addEntity } = makeCore()
        const changed: IEntity[] = [{ ...rootEntity, version: "2" }]
        mockChangedEntities = changed
        const source = new CoreCratePublishSource({
            core,
            crateId: "crate-1",
            crateService: makeCrateService(),
            repositoryService: makeRepositoryService()
        })
        await source.savePendingChanges()
        expect(addEntity).toHaveBeenCalledWith(changed[0], true)
    })
})

describe("ensureVersion", () => {
    function sourceWith(graph: IEntity[]): {
        source: CoreCratePublishSource
        updateEntity: jest.Mock
        graph: IEntity[]
    } {
        const { core, updateEntity } = makeCore(graph)
        const source = new CoreCratePublishSource({
            core,
            crateId: "crate-1",
            crateService: makeCrateService(),
            repositoryService: makeRepositoryService()
        })
        return { source, updateEntity, graph }
    }

    it("does nothing when the root already carries the version", async () => {
        const { source, updateEntity } = sourceWith(makeGraph())
        await source.ensureVersion("1")
        expect(updateEntity).not.toHaveBeenCalled()
    })

    it("writes the version when missing", async () => {
        const graph = makeGraph()
        delete rootEntity.version
        const { source, updateEntity } = sourceWith(graph)
        await source.ensureVersion("1")
        expect(updateEntity).toHaveBeenCalledWith(expect.objectContaining({ version: "1" }))
    })

    it("trims the version and rewrites when normalized value differs", async () => {
        const graph = makeGraph()
        graph[1] = { ...rootEntity, version: "  " }
        const { source, updateEntity } = sourceWith(graph)
        await source.ensureVersion("1")
        expect(updateEntity).toHaveBeenCalledWith(expect.objectContaining({ version: "1" }))
    })

    it("throws a validation error for an empty version", async () => {
        const { source } = sourceWith(makeGraph())
        await expect(source.ensureVersion("  ")).rejects.toMatchObject({ kind: "validation" })
    })
})

describe("applyPublishResult", () => {
    it("writes the DOI and the publication date to the root", async () => {
        const graph = makeGraph()
        const { core, updateEntity } = makeCore(graph)
        const source = new CoreCratePublishSource({
            core,
            crateId: "crate-1",
            crateService: makeCrateService(),
            repositoryService: makeRepositoryService()
        })
        await source.applyPublishResult({
            repositoryId: "echo",
            recordId: "echo-1",
            doi: "10.5072/echo.1",
            recordUrl: "https://example.org/records/echo-1",
            version: "1",
            publishedAt: "2026-11-24T10:00:00.000Z"
        })
        const updated = updateEntity.mock.calls[0][0] as IEntity
        expect(updated.identifier).toContain("https://doi.org/10.5072/echo.1")
        expect(updated.datePublished).toBe("2026-11-24")
        expect(updated["@id"]).toBe("./")
    })

    it("never overwrites an existing datePublished", async () => {
        const graph = makeGraph()
        graph[1] = { ...rootEntity, datePublished: "2020-01-01" }
        const { core, updateEntity } = makeCore(graph)
        const source = new CoreCratePublishSource({
            core,
            crateId: "crate-1",
            crateService: makeCrateService(),
            repositoryService: makeRepositoryService()
        })
        await source.applyPublishResult({
            repositoryId: "echo",
            recordId: "echo-1",
            doi: "10.5072/echo.1",
            version: "1",
            publishedAt: "2026-11-24T10:00:00.000Z"
        })
        const updated = updateEntity.mock.calls[0][0] as IEntity
        expect(updated.datePublished).toBe("2020-01-01")
    })

    it("is a no-op when the result has no DOI", async () => {
        const graph = makeGraph()
        graph[1] = { ...rootEntity, datePublished: "2020-01-01" }
        const { core, updateEntity } = makeCore(graph)
        const source = new CoreCratePublishSource({
            core,
            crateId: "crate-1",
            crateService: makeCrateService(),
            repositoryService: makeRepositoryService()
        })
        await source.applyPublishResult({
            repositoryId: "echo",
            recordId: "echo-1",
            version: "1",
            publishedAt: "2026-11-24T10:00:00.000Z"
        })
        expect(updateEntity).not.toHaveBeenCalled()
    })

    it("wraps missing roots as write-back errors", async () => {
        const { core } = makeCore([])
        const source = new CoreCratePublishSource({
            core,
            crateId: "crate-1",
            crateService: makeCrateService(),
            repositoryService: makeRepositoryService()
        })
        await expect(
            source.applyPublishResult({
                repositoryId: "echo",
                recordId: "echo-1",
                version: "1",
                publishedAt: "2026-11-24T10:00:00.000Z"
            })
        ).rejects.toBeInstanceOf(PublishError)
    })
})
