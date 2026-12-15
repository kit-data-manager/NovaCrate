/**
 * Pure helpers for the DOI write-back and version normalization rules
 * (architecture plan §9). Kept dependency-free so they are easy to unit test
 * and shared by the source, the adapter layers, and the review form.
 */

/** Strip `https://doi.org/`, `http://dx.doi.org/`, and `doi:` prefixes; lowercase. */
export function normalizeDoi(value: string): string {
    return value
        .trim()
        .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
        .replace(/^doi:/i, "")
        .replace(/^DOI:\s*/i, "")
        .toLowerCase()
}

/** Returns true when the string looks like a DOI (`10.<number>/...`). */
export function isDoi(value: string): boolean {
    return /^10\.\d+\/\S+$/i.test(normalizeDoi(value))
}

/**
 * Idempotently add the given DOI to the root entity's `identifier` property.
 * - Never modifies `@id`.
 * - Preserves existing identifiers.
 * - Converts a single string `identifier` into an array when the DOI is new.
 * - Deduplicates using {@link normalizeDoi}; when the DOI is already present
 *   the root is returned unchanged (original representation preserved).
 */
export function applyDoi(root: IEntity, doi: string): IEntity {
    const doiValue = `https://doi.org/${normalizeDoi(doi)}`
    const current = root.identifier

    if (current === undefined) {
        return { ...root, identifier: doiValue }
    }

    const values = Array.isArray(current) ? [...current] : [current]
    const alreadyPresent = values.some(
        (value) => typeof value === "string" && normalizeDoi(value) === normalizeDoi(doi)
    )

    if (alreadyPresent) return root
    values.push(doiValue)
    return { ...root, identifier: values }
}

/** Extract the first DOI-looking string from the root's `identifier`, if any. */
export function getDoiFromIdentifier(root: IEntity): string | undefined {
    const current = root.identifier
    if (current === undefined) return undefined
    const values = Array.isArray(current) ? current : [current]
    return values.find((value): value is string => typeof value === "string" && isDoi(value))
}

/**
 * Normalize a root `version` value to a single string.
 * Returns `null` when the value is missing/empty/ambiguous (multiple values,
 * empty strings in an array, or a non-string value). The caller decides the
 * fallback default (the plan uses `"1"`).
 */
export function normalizeVersion(value: EntityPropertyTypes | undefined): string | null {
    if (value === undefined) return null
    if (typeof value === "string") return value.trim() || null
    if (Array.isArray(value)) {
        const strings = value.filter((entry): entry is string => typeof entry === "string")
        if (strings.length === 1) return strings[0].trim() || null
        return null
    }
    return null
}
