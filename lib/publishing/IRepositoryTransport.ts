export type ProgressListener = (progress: { transferred: number; total: number }) => void

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

export interface RepositoryRequest {
    readonly url: string
    readonly method: HttpMethod
    readonly headers?: Record<string, string>
    readonly body?: BodyInit | null
    readonly signal?: AbortSignal
}

/**
 * HTTP contract between adapters and the outside world. Two implementations
 * are possible (see architecture plan §4.4):
 *
 * - `DirectTransport` (v1): browser `fetch`/`XMLHttpRequest` with
 *   `Authorization: Bearer <token>` to the repository API.
 * - `ProxyTransport` (Phase 3): a same-origin Next.js route that attaches an
 *   HttpOnly-cookie session server-side.
 *
 * Adapters are unaware of which transport is used.
 */
export interface IRepositoryTransport {
    request<T>(request: RepositoryRequest): Promise<T>
    upload(
        url: string,
        file: Blob,
        options: {
            headers?: Record<string, string>
            signal?: AbortSignal
            onProgress?: ProgressListener
        }
    ): Promise<void>
}
