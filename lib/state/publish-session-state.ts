import { create } from "zustand"
import { immer } from "zustand/middleware/immer"
import { createJSONStorage, persist, unstable_ssrSafe as ssrSafe } from "zustand/middleware"
import { PublishSessionRecord, PublishSessionStore } from "@/lib/publishing/types"

/**
 * Per-crate publish session (architecture plan §8.3). Contains only non-
 * sensitive flow state — draft ids, metadata values, published results.
 * Access tokens never live here.
 *
 * - Persisted in `localStorage` under `novacrate-publish-sessions` so a reload
 *   can offer to resume an existing draft.
 * - A tab that observes a newer `updatedAt` for the same crate must re-read
 *   before publishing (BroadcastChannel sync is a future enhancement).
 */
export interface PublishSessionState extends PublishSessionStore {
    /** Records keyed by crate id. */
    records: Record<string, PublishSessionRecord>
    /** Drop every record (used on logout/reset flows). */
    clearAll(): void
}

export const usePublishSessionStore = create<PublishSessionState>()(
    ssrSafe(
        persist(
            immer((set, get) => ({
                records: {},

                load(crateId: string): PublishSessionRecord | undefined {
                    return get().records[crateId]
                },

                save(record: PublishSessionRecord) {
                    set((state) => {
                        state.records[record.crateId] = record
                    })
                },

                clear(crateId: string) {
                    set((state) => {
                        delete state.records[crateId]
                    })
                },

                clearAll() {
                    set({ records: {} })
                }
            })),
            {
                name: "novacrate-publish-sessions",
                storage: createJSONStorage(() => localStorage)
            }
        )
    )
)
