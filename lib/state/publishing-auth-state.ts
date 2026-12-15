import { create } from "zustand"
import { immer } from "zustand/middleware/immer"
import { createJSONStorage, persist, unstable_ssrSafe as ssrSafe } from "zustand/middleware"
import { AuthSession, PublishingAuthStore } from "@/lib/publishing/types"

/**
 * Dedicated auth store for repository access tokens (architecture plan §6.2).
 *
 * - Backed by `sessionStorage` by default; tokens disappear when the browser
 *   session ends. (A “Remember on this device” `localStorage` opt-in is a
 *   future enhancement.)
 * - Keyed by repository id.
 * - Must never be merged into `publish-session-state`; tokens never appear in
 *   the publish session or in logs.
 */
export interface PublishingAuthState extends PublishingAuthStore {
    /** Sessions keyed by repository id. */
    sessions: Record<string, AuthSession>
}

export const usePublishingAuthStore = create<PublishingAuthState>()(
    ssrSafe(
        persist(
            immer((set, get) => ({
                sessions: {},

                getSession(repositoryId: string): AuthSession | undefined {
                    return get().sessions[repositoryId]
                },

                setSession(session: AuthSession) {
                    set((state) => {
                        state.sessions[session.repositoryId] = {
                            ...session,
                            scopes: [...session.scopes]
                        }
                    })
                },

                clearSession(repositoryId: string) {
                    set((state) => {
                        delete state.sessions[repositoryId]
                    })
                },

                clearAll() {
                    set({ sessions: {} })
                }
            })),
            {
                name: "novacrate-publishing-auth",
                storage: createJSONStorage(() => sessionStorage)
            }
        )
    )
)
