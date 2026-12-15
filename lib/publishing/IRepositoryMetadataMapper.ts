import {
    CrateSnapshot,
    MetadataMappingResult,
    RepositoryMetadataIssue,
    RepositoryMetadataSchema,
    RepositoryMetadataValues
} from "./types"

/**
 * Maps a RO-Crate snapshot into the repository's own metadata format.
 *
 * `mapCrate` is a pure function over {@link CrateSnapshot}; every produced
 * value carries a `source` and `confidence` so the review form can show
 * provenance next to each input. Unknown values are never invented: fields
 * that cannot be mapped are marked missing and the user decides.
 *
 * This is what makes adding a new repository mostly a data-mapping exercise
 * rather than a UI project — the Publish page drives itself from
 * {@link schema}.
 */
export interface IRepositoryMetadataMapper {
    /** The review-form schema. The UI iterates this; never hard-codes fields. */
    readonly schema: RepositoryMetadataSchema

    mapCrate(snapshot: CrateSnapshot): MetadataMappingResult

    /** Convert reviewed form values into the repository request payload. */
    toPayload(values: RepositoryMetadataValues): unknown

    /** Validate reviewed form values; the service blocks publish on errors. */
    validate(values: RepositoryMetadataValues): readonly RepositoryMetadataIssue[]
}
