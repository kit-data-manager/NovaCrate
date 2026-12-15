import { AuthSession, AuthValidation, AuthMethod } from "./types"

/**
 * Produces and validates {@link AuthSession} objects for one repository.
 * Auth providers never mutate crate state and never persist tokens themselves;
 * the {@link PublishingAuthStore} is responsible for storage.
 *
 * The same bearer-token transport backs both `"oauth2"` and
 * `"personal-access-token"` sessions — the UI and the rest of the flow are
 * identical; only the way the session is established differs.
 */
export interface IRepositoryAuthProvider {
    readonly repositoryId: string
    readonly methods: readonly AuthMethod[]

    /** Return the currently stored session for this repository, if any. */
    getSession(): Promise<AuthSession | null>
    /** Validate a token against a lightweight identity endpoint. */
    loginWithToken?(token: string): Promise<AuthSession>
    /** Start an OAuth authorization-code flow (Phase 3). */
    beginOAuth?(): Promise<void>
    /** Complete an OAuth callback; returns the resulting session (Phase 3). */
    completeOAuth?(params: URLSearchParams): Promise<AuthSession>
    /** Refresh an expired session, if the repository supports it. */
    refresh?(session: AuthSession): Promise<AuthSession>
    /** Check a stored session is still usable. */
    validate(session: AuthSession): Promise<AuthValidation>
    /** Drop any repository-local auth state (the store is cleared separately). */
    logout(): Promise<void>
}
