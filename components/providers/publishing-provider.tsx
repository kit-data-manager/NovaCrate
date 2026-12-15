"use client"

import { createContext, PropsWithChildren, useContext, useEffect, useState } from "react"
import { useCore } from "@/components/providers/core-provider"
import { usePersistence } from "@/components/providers/persistence-provider"
import { CoreCratePublishSource } from "@/lib/publishing/CratePublishSource"
import { PublishingService } from "@/lib/publishing/PublishingService"
import { RepositoryRegistry } from "@/lib/publishing/RepositoryRegistry"
import { createRepositoryRegistry } from "@/lib/publishing/repositories"
import { editorState } from "@/lib/state/editor-state"
import { usePublishingAuthStore } from "@/lib/state/publishing-auth-state"
import { usePublishSessionStore } from "@/lib/state/publish-session-state"
import { useCrateMutations } from "@/lib/hooks/use-crate-mutations"
import { LoadingHero } from "@/components/loading-hero"

export interface PublishingContextValue {
    service: PublishingService | null
    registry: RepositoryRegistry | null
}

export const PublishingContext = createContext<PublishingContextValue>({
    service: null,
    registry: null
})

/**
 * Creates one {@link CoreCratePublishSource} per crate and one
 * {@link PublishingService} per page mount (architecture plan §8.3).
 *
 * Must be mounted inside both `CoreProvider` and `PersistenceProvider` — the
 * publish route's `layout.tsx` does this. The service is rebuilt whenever the
 * open crate or the repository service changes, and disposed (aborting all
 * in-flight requests) on unmount.
 */
export function PublishingProvider({ children }: PropsWithChildren) {
    const core = useCore()
    const persistence = usePersistence()
    const { saveAllEntities } = useCrateMutations()

    const [value, setValue] = useState<PublishingContextValue>({
        service: null,
        registry: null
    })

    const [persistenceTick, setPersistenceTick] = useState(0)

    useEffect(() => {
        const remove = persistence.events.addEventListener("crate-service-changed", () => {
            setPersistenceTick((tick) => tick + 1)
        })
        const removeRepository = persistence.events.addEventListener(
            "repository-service-changed",
            () => {
                setPersistenceTick((tick) => tick + 1)
            }
        )
        return () => {
            remove()
            removeRepository()
        }
    }, [persistence])

    useEffect(() => {
        const crateId = persistence.getCrateId()
        const crateService = persistence.getCrateService()
        if (!crateId || !crateService) {
            setValue({ service: null, registry: null })
            return
        }

        const source = new CoreCratePublishSource({
            core,
            crateId,
            crateService,
            repositoryService: persistence.getRepositoryService() ?? undefined,
            savePendingChanges: async () => {
                const changed = editorState.getState().getChangedEntities()
                if (changed.length > 0) await saveAllEntities(changed)
            }
        })

        const registry = createRepositoryRegistry()
        const service = new PublishingService(
            source,
            registry,
            usePublishingAuthStore.getState(),
            usePublishSessionStore.getState()
        )

        setValue({ service, registry })

        return () => {
            service.dispose()
        }
    }, [core, persistence, persistenceTick, saveAllEntities])

    if (!value.service || !value.registry) return <LoadingHero />

    return <PublishingContext.Provider value={value}>{children}</PublishingContext.Provider>
}

/**
 * Returns the publishing service, the repository registry, and the current
 * state-machine step. Always available inside a {@link PublishingProvider}.
 */
export function usePublishing(): { service: PublishingService; registry: RepositoryRegistry } & {
    state: ReturnType<PublishingService["getState"]>
} {
    const ctx = useContext(PublishingContext)
    const service = ctx.service
    const registry = ctx.registry
    if (!service || !registry) {
        throw new Error("usePublishing must be used within a PublishingProvider")
    }
    const [state, setState] = useState<ReturnType<PublishingService["getState"]>>(() =>
        service.getState()
    )

    useEffect(() => {
        const remove = service.events.addEventListener("state-changed", setState)
        return remove
    }, [service])

    return { service, registry, state }
}
