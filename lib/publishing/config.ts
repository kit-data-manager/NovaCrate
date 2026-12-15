/**
 * Deployment configuration for the publishing feature (architecture plan §14).
 * All values are `NEXT_PUBLIC_*` and safe to expose to the browser; OAuth
 * client secrets and the session cookie secret stay server-only (Phase 3).
 */

/** Master switch for the Publish page and its navigation entry. */
export const PUBLISHING_ENABLED = process.env.NEXT_PUBLIC_PUBLISHING_ENABLED === "true"

export type ZenodoMode = "production" | "sandbox"

/** `production` or `sandbox`; selects the default Zenodo API base URL (Phase 1). */
export const ZENODO_MODE: ZenodoMode =
    process.env.NEXT_PUBLIC_ZENODO_MODE === "sandbox" ? "sandbox" : "production"

/**
 * Optional explicit Zenodo/InvenioRDM API base URL (a proxy, a test instance,
 * or an institutional InvenioRDM instance). Used in Phase 1.
 */
export const ZENODO_API_BASE_URL = process.env.NEXT_PUBLIC_ZENODO_API_BASE_URL

export const ZENODO_PRODUCTION_BASE_URL = "https://zenodo.org/api"
export const ZENODO_SANDBOX_BASE_URL = "https://sandbox.zenodo.org/api"
