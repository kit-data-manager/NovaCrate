/**
 * Error taxonomy for the publishing layer. Every error that crosses the
 * `lib/publishing` boundary is a {@link PublishError}; adapter-specific or
 * transport errors are wrapped, never thrown raw.
 *
 * See the architecture plan (§11) for the mapping between repository responses
 * and these kinds.
 */
export type PublishErrorKind =
    | "auth"
    | "auth-scope"
    | "validation"
    | "metadata"
    | "network"
    | "rate-limit"
    | "not-found"
    | "conflict"
    | "repository"
    | "write-back"
    | "cancelled"
    | "unknown"

export class PublishError extends Error {
    readonly kind: PublishErrorKind
    readonly cause?: unknown
    readonly retryable: boolean

    constructor(kind: PublishErrorKind, message: string, cause?: unknown, retryable = false) {
        super(message)
        this.name = "PublishError"
        this.kind = kind
        this.cause = cause
        this.retryable = retryable
    }
}

export function isPublishError(error: unknown): error is PublishError {
    return error instanceof PublishError
}
