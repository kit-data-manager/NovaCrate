import { ICoreService } from "@/lib/core/ICoreService"
import { ICrateService } from "@/lib/core/persistence/ICrateService"
import { IRepositoryService } from "@/lib/core/persistence/IRepositoryService"
import { editorState } from "@/lib/state/editor-state"
import { findEntity, getRootEntityID, normalizeIdentifier } from "@/lib/utils"
import { PublishError } from "./errors"
import { applyDoi, isDoi, normalizeVersion } from "./doi"
import { CrateSnapshot, ICratePublishSource, PublishFileInfo, PublishResult } from "./types"

export interface CoreCratePublishSourceOptions {
    core: ICoreService
    crateId: string
    crateService: ICrateService
    /** When absent (e.g. a backend without archive export), publishing is unavailable. */
    repositoryService?: IRepositoryService
    /**
     * Optional handler for persisting pending editor changes (save
     * `getChangedEntities()` through the normal save path). When omitted, the
     * source writes through {@link ICoreService.getMetadataService} directly.
     */
    savePendingChanges?: () => Promise<void>
}

function asEntityMap(entities: readonly IEntity[]): Map<string, IEntity> {
    return new Map(entities.map((entity) => [entity["@id"], entity]))
}

function fileSizeFor(entity: IEntity): number {
    const contentSize = entity.contentSize
    if (typeof contentSize === "string") {
        const parsed = Number(contentSize.trim())
        if (Number.isFinite(parsed) && parsed >= 0) return parsed
    }
    return 0
}

/**
 * The crate-facing implementation of {@link ICratePublishSource}. Composes the
 * core layer (entities, context, profiles), the crate service (raw metadata),
 * the file service (file listing), and the repository service (archive
 * generation). Constructed by `PublishingProvider`, never by adapters.
 */
export class CoreCratePublishSource implements ICratePublishSource {
    readonly crateId: string

    constructor(private readonly options: CoreCratePublishSourceOptions) {
        this.crateId = options.crateId
    }

    async getSnapshot(): Promise<CrateSnapshot> {
        const { core, crateService, crateId } = this.options

        const rawMetadata = await crateService.getMetadata()
        let metadata: ICrate
        try {
            metadata = JSON.parse(rawMetadata) as ICrate
        } catch (e) {
            throw new PublishError("repository", "Could not read the crate metadata", e)
        }

        const entities = metadata["@graph"] ?? []
        const entityMap = asEntityMap(entities)
        const rootId = getRootEntityID(entityMap)
        const rootEntity = rootId ? findEntity(entityMap, rootId) : undefined
        if (!rootEntity) {
            throw new PublishError(
                "validation",
                "The crate does not have a root entity. Add one before publishing."
            )
        }

        const handlers = core.getProfileService().getProfileHandlers()
        const profiles = handlers.map((handler) => ({
            name: handler.name,
            uri: handler.profileUri,
            ready: handler.getIsReady()
        }))

        const files: PublishFileInfo[] = []
        for (const entity of entities) {
            const entityId = entity["@id"]
            // Data entities live under the crate root; the metadata descriptor is not a payload file.
            if (entityId === "ro-crate-metadata.json") continue
            if (entityId.startsWith("./") || entityId.startsWith("http") || entityId.startsWith("https")) {
                continue
            }
            if (isDataEntity(entity)) {
                files.push({ path: entityId, size: fileSizeFor(entity) })
            }
        }

        return {
            crateId,
            metadata,
            rawMetadata,
            rootEntity,
            entities,
            specification: editorState.getState().crateContext.specification,
            profiles,
            files,
            totalSize: files.reduce((sum, file) => sum + file.size, 0)
        }
    }

    async getArchive(): Promise<Blob> {
        const { repositoryService, crateId } = this.options
        if (!repositoryService) {
            throw new PublishError(
                "repository",
                "Publishing is not available for this storage backend"
            )
        }
        return repositoryService.getCrateAs(crateId, "zip")
    }

    async savePendingChanges(): Promise<void> {
        if (this.options.savePendingChanges) {
            await this.options.savePendingChanges()
            return
        }
        const changed = editorState.getState().getChangedEntities()
        if (changed.length === 0) return
        const metadata = this.options.core.getMetadataService()
        for (const entity of changed) {
            const isNew = !editorState.getState().initialEntities.has(entity["@id"])
            if (isNew) await metadata.addEntity(entity, true)
            else await metadata.updateEntity(entity)
        }
    }

    async ensureVersion(version: string): Promise<void> {
        if (!version || !version.trim()) {
            throw new PublishError("validation", "A version is required before publishing")
        }
        const root = this.findRoot()
        if (normalizeVersion(root.version) === version.trim()) return

        const updated = { ...root, version: version.trim() }
        await this.options.core.getMetadataService().updateEntity(updated)

        const persisted = this.findRoot()
        if (normalizeVersion(persisted.version) !== version.trim()) {
            throw new PublishError(
                "write-back",
                "The version could not be written to the crate before publishing"
            )
        }
    }

    async applyPublishResult(result: PublishResult): Promise<void> {
        const root = this.findRoot()
        let updated = root
        if (result.doi && isDoi(result.doi)) {
            updated = applyDoi(updated, result.doi)
        }
        if (updated.datePublished === undefined && result.publishedAt) {
            updated = { ...updated, datePublished: result.publishedAt.slice(0, 10) }
        }
        if (updated === root) return
        await this.options.core.getMetadataService().updateEntity(updated)
    }

    private findRoot(): IEntity {
        const entities = this.options.core.getMetadataService().getEntities()
        const entityMap = asEntityMap(entities)
        const rootId = getRootEntityID(entityMap)
        const root = rootId ? findEntity(entityMap, rootId) : undefined
        if (!root) {
            throw new PublishError(
                "write-back",
                "Could not find the root entity to write the publication result"
            )
        }
        return root
    }
}

function isDataEntity(entity: IEntity): boolean {
    const types = Array.isArray(entity["@type"]) ? entity["@type"] : [entity["@type"]]
    return types.some((type) => {
        const normalized = normalizeIdentifier(type)
        return (
            normalized === "https://schema.org/MediaObject" ||
            normalized === "https://schema.org/Dataset" ||
            normalized === "File" ||
            normalized === "Dataset"
        )
    })
}
