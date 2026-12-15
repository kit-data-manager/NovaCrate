import { RepositoryRegistry } from "@/lib/publishing/RepositoryRegistry"
import { createEchoRepository } from "./echo/EchoRepository"

/**
 * Static registry of repository adapters (architecture plan §12.1). Echo is
 * registered for UI development and tests. The Zenodo adapter, which is the
 * same class as the institutional InvenioRDM adapter with an instance
 * configuration, registers here in Phase 1.
 */
export function createRepositoryRegistry(): RepositoryRegistry {
    return new RepositoryRegistry([createEchoRepository()])
}
