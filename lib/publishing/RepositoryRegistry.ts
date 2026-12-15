import { IDataRepository } from "./IDataRepository"
import { RepositoryDescriptor } from "./types"

/**
 * Static registry of repository adapters. The UI and the publishing service
 * consume descriptors and look up adapters by id — they never import
 * repository-specific code.
 */
export class RepositoryRegistry {
    constructor(private readonly repositories: readonly IDataRepository[]) {}

    getAll(): readonly IDataRepository[] {
        return [...this.repositories]
    }

    get(id: string): IDataRepository | undefined {
        return this.repositories.find((repository) => repository.descriptor.id === id)
    }

    getDescriptors(): RepositoryDescriptor[] {
        return this.repositories.map((repository) => repository.descriptor)
    }

    has(id: string): boolean {
        return this.get(id) !== undefined
    }
}
