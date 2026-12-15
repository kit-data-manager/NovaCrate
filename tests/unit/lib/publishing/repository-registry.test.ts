import { RepositoryRegistry } from "@/lib/publishing/RepositoryRegistry"
import { createEchoRepository } from "@/lib/publishing/repositories/echo/EchoRepository"
import { describeRepositoryContract } from "../../../helpers/repository-contract"
import { IDataRepository } from "@/lib/publishing/IDataRepository"

describe("RepositoryRegistry", () => {
    const echo = createEchoRepository()

    it("returns all registered descriptors", () => {
        const registry = new RepositoryRegistry([echo])
        const descriptors = registry.getDescriptors()
        expect(descriptors.map((descriptor) => descriptor.id)).toEqual(["echo"])
    })

    it("looks up an adapter by id", () => {
        const registry = new RepositoryRegistry([echo])
        expect(registry.get("echo")).toBe(echo)
    })

    it("returns undefined for unknown ids", () => {
        const registry = new RepositoryRegistry([echo])
        expect(registry.get("zenodo")).toBeUndefined()
        expect(registry.has("zenodo")).toBe(false)
    })

    it("never exposes internal array mutations", () => {
        const registry = new RepositoryRegistry([echo])
        ;(registry.getAll() as IDataRepository[]).pop()
        expect(registry.getAll().length).toBe(1)
    })

    it("reports accurate echo capabilities", () => {
        expect(echo.descriptor.capabilities).toMatchObject({
            drafting: true,
            versioning: "none",
            upload: "archive",
            communitySelection: false,
            sandbox: true
        })
    })
})

const echo = createEchoRepository()
describeRepositoryContract(
    "Echo repository",
    () => createEchoRepository(),
    () => ({
        repositoryId: "echo",
        method: "personal-access-token",
        accessToken: "echo-token",
        scopes: [],
        account: { id: "echo-user", displayName: "Echo User" }
    }),
    (values = { title: "Test crate", description: "A test description", version: "1" }) => ({
        metadata: values,
        version: String(values.version ?? "1"),
        upload: {
            mode: "archive",
            archive: new Blob(["zip-content"], { type: "application/zip" }),
            fileName: "test-crate-v1.zip"
        }
    })
)
