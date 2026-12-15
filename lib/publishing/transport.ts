import { IRepositoryTransport } from "./IRepositoryTransport"

/**
 * Transport used by the service when an adapter does not expose one (see
 * {@link IDataRepository.transport}). Fails loudly so tests and adapters
 * notice missing transports instead of silently looping.
 */
export const doNothingTransport: IRepositoryTransport = {
    async request() {
        throw new Error("No transport configured for this repository")
    },
    async upload() {
        throw new Error("No transport configured for this repository")
    }
}
