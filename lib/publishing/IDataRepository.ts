import {
    ExistingPublication,
    ProgressListener,
    PublicationDraft,
    PublishContext,
    PublishInput,
    PublishResult,
    RepositoryDescriptor
} from "./types"
import type { IRepositoryTransport } from "./IRepositoryTransport"
import { IRepositoryAuthProvider } from "./IRepositoryAuthProvider"
import { IRepositoryMetadataMapper } from "./IRepositoryMetadataMapper"

/**
 * Contract implemented by every repository adapter (Zenodo, institutional
 * InvenioRDM, Dataverse, RADAR, …).
 *
 * The publishing service orchestrates; adapters translate. Adapters only ever
 * see `AuthSession` objects — the transport owns the bearer-token header.
 *
 * `createDraft` must be safe to call for repositories without drafting: it
 * returns a session identifier that `publishDraft` can use. `uploadFiles` is
 * separate from `publishDraft` so the UI can show progress and a failed upload
 * never publishes.
 */
export interface IDataRepository {
    readonly descriptor: RepositoryDescriptor
    readonly auth: IRepositoryAuthProvider
    readonly metadata: IRepositoryMetadataMapper
    /** The transport used to build {@link PublishContext} objects. */
    readonly transport: IRepositoryTransport

    createDraft(input: PublishInput, ctx: PublishContext): Promise<PublicationDraft>
    updateDraft(
        draftId: string,
        input: PublishInput,
        ctx: PublishContext
    ): Promise<PublicationDraft>
    uploadFiles(
        draftId: string,
        input: PublishInput,
        ctx: PublishContext,
        onProgress: ProgressListener
    ): Promise<void>
    publishDraft(draftId: string, ctx: PublishContext): Promise<PublishResult>
    discardDraft(draftId: string, ctx: PublishContext): Promise<void>
    /** Optional: when absent, resuming restarts from metadata review. */
    getDraft?(draftId: string, ctx: PublishContext): Promise<PublicationDraft | null>
    /** Optional: Phase 3 versioning and duplicate detection. */
    resolvePublication?(
        identifier: string,
        ctx: PublishContext
    ): Promise<ExistingPublication | null>
}
