import {
    applyDoi,
    getDoiFromIdentifier,
    isDoi,
    normalizeDoi,
    normalizeVersion
} from "@/lib/publishing/doi"

function root(extra: Partial<IEntity> = {}): IEntity {
    return { "@id": "./", "@type": "Dataset", name: "Crate", ...extra }
}

describe("normalizeDoi", () => {
    it("returns a bare DOI unchanged (lowercased)", () => {
        expect(normalizeDoi("10.5281/zenodo.123456")).toBe("10.5281/zenodo.123456")
    })

    it("strips the https://doi.org/ prefix", () => {
        expect(normalizeDoi("https://doi.org/10.5281/zenodo.123456")).toBe(
            "10.5281/zenodo.123456"
        )
    })

    it("strips the http://dx.doi.org/ prefix", () => {
        expect(normalizeDoi("http://dx.doi.org/10.5281/zenodo.123456")).toBe(
            "10.5281/zenodo.123456"
        )
    })

    it("strips the doi: prefix", () => {
        expect(normalizeDoi("doi:10.5281/zenodo.123456")).toBe("10.5281/zenodo.123456")
    })

    it("trims surrounding whitespace and lowercases", () => {
        expect(normalizeDoi("  https://DOI.ORG/10.5281/zenodo.ABC  ")).toBe(
            "10.5281/zenodo.abc"
        )
    })
})

describe("isDoi", () => {
    it("accepts a valid DOI", () => {
        expect(isDoi("10.5281/zenodo.123456")).toBe(true)
    })

    it("accepts a resolvable DOI URL", () => {
        expect(isDoi("https://doi.org/10.5072/zenodo.1")).toBe(true)
    })

    it("rejects values that are not DOIs", () => {
        expect(isDoi("10.5281")).toBe(false)
        expect(isDoi("https://example.com/resource")).toBe(false)
        expect(isDoi("not-a-doi")).toBe(false)
    })
})

describe("applyDoi", () => {
    it("adds a single DOI when the root has no identifier", () => {
        const result = applyDoi(root(), "10.5281/zenodo.1")
        expect(result.identifier).toBe("https://doi.org/10.5281/zenodo.1")
        expect(result["@id"]).toBe("./")
    })

    it("converts a string identifier into an array and appends the DOI", () => {
        const result = applyDoi(root({ identifier: "https://example.com/resource" }), "10.1/abc")
        expect(result.identifier).toEqual([
            "https://example.com/resource",
            "https://doi.org/10.1/abc"
        ])
    })

    it("appends to an existing identifier array and preserves every value", () => {
        const result = applyDoi(
            root({ identifier: ["https://example.com/a", "https://example.com/b"] }),
            "10.1/abc"
        )
        expect(result.identifier).toEqual([
            "https://example.com/a",
            "https://example.com/b",
            "https://doi.org/10.1/abc"
        ])
    })

    it("does not duplicate an existing DOI (URL vs bare, case-insensitive)", () => {
        const result = applyDoi(
            root({ identifier: "https://doi.org/10.5281/Zenodo.1" }),
            "10.5281/zenodo.1"
        )
        expect(result.identifier).toBe("https://doi.org/10.5281/Zenodo.1")
    })

    it("does not duplicate when the DOI is already in an array", () => {
        const result = applyDoi(
            root({ identifier: ["https://example.com/a", "doi:10.1/abc"] }),
            "https://doi.org/10.1/abc"
        )
        expect(result.identifier).toEqual(["https://example.com/a", "doi:10.1/abc"])
    })

    it("is idempotent when called repeatedly (retry safety)", () => {
        let entity = root()
        for (let i = 0; i < 3; i++) {
            entity = applyDoi(entity, "10.5281/zenodo.9")
        }
        // The first call adds a single string; later calls are no-ops so the
        // original representation (a string) is preserved.
        expect(entity.identifier).toEqual("https://doi.org/10.5281/zenodo.9")
    })

    it("never modifies @id (duplicate publish retry)", () => {
        const result = applyDoi(root({ "@id": "./" }), "10.1/x")
        expect(result["@id"]).toBe("./")
    })
})

describe("getDoiFromIdentifier", () => {
    it("returns the first DOI-valued identifier", () => {
        expect(getDoiFromIdentifier(root({ identifier: ["https://example.com/a", "10.1/b"] }))).toBe(
            "10.1/b"
        )
    })

    it("returns undefined when no identifier looks like a DOI", () => {
        expect(getDoiFromIdentifier(root({ identifier: "https://example.com/a" }))).toBeUndefined()
        expect(getDoiFromIdentifier(root())).toBeUndefined()
    })
})

describe("normalizeVersion", () => {
    it("returns null when the version is missing", () => {
        expect(normalizeVersion(undefined)).toBeNull()
    })

    it("returns null for an empty string", () => {
        expect(normalizeVersion("")).toBeNull()
        expect(normalizeVersion("   ")).toBeNull()
    })

    it("trims a single string", () => {
        expect(normalizeVersion(" 1.2 ")).toBe("1.2")
    })

    it("accepts a single-element string array", () => {
        expect(normalizeVersion(["2.0"])).toBe("2.0")
    })

    it("returns null for a multi-value array (ambiguous)", () => {
        expect(normalizeVersion(["1.0", "2.0"])).toBeNull()
    })

    it("returns null for a non-string value", () => {
        expect(normalizeVersion({ "@id": "./version" })).toBeNull()
    })
})
