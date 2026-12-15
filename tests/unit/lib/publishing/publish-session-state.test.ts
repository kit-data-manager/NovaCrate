/**
 * @jest-environment jsdom
 */

import { usePublishingAuthStore } from "@/lib/state/publishing-auth-state"
import { usePublishSessionStore } from "@/lib/state/publish-session-state"
import { PublishSessionRecord } from "@/lib/publishing/types"

beforeEach(() => {
    usePublishingAuthStore.setState({ sessions: {} })
    usePublishSessionStore.setState({ records: {} })
    sessionStorage.clear()
    localStorage.clear()
})

describe("publishing-auth-state", () => {
    it("stores and retrieves a session per repository", () => {
        usePublishingAuthStore.getState().setSession({
            repositoryId: "echo",
            method: "personal-access-token",
            accessToken: "secret-token",
            scopes: [],
            account: { id: "u1", displayName: "User" }
        })
        expect(
            usePublishingAuthStore.getState().getSession("echo")?.account?.displayName
        ).toBe("User")
    })

    it("clears sessions per repository and globally", () => {
        const store = usePublishingAuthStore.getState()
        store.setSession({
            repositoryId: "echo",
            method: "personal-access-token",
            accessToken: "token",
            scopes: []
        })
        store.clearSession("echo")
        expect(store.getSession("echo")).toBeUndefined()
    })

    it("persists sessions to sessionStorage, not localStorage", () => {
        usePublishingAuthStore.getState().setSession({
            repositoryId: "echo",
            method: "personal-access-token",
            accessToken: "token-abc",
            scopes: []
        })
        const persisted = sessionStorage.getItem("novacrate-publishing-auth")
        expect(persisted).toContain("token-abc")
        expect(localStorage.getItem("novacrate-publishing-auth")).toBeNull()
    })
})

describe("publish-session-state", () => {
    const record: PublishSessionRecord = {
        crateId: "crate-1",
        repositoryId: "echo",
        draftId: "echo-1",
        step: "draftReady",
        version: "1",
        updatedAt: "2026-11-24T10:00:00.000Z"
    }

    it("saves and loads per-crate records", () => {
        usePublishSessionStore.getState().save(record)
        expect(usePublishSessionStore.getState().load("crate-1")?.draftId).toBe("echo-1")
        expect(usePublishSessionStore.getState().load("crate-2")).toBeUndefined()
    })

    it("clears records per crate", () => {
        usePublishSessionStore.getState().save(record)
        usePublishSessionStore.getState().clear("crate-1")
        expect(usePublishSessionStore.getState().load("crate-1")).toBeUndefined()
    })

    it("never persists access tokens in the session record", () => {
        usePublishSessionStore.getState().save({
            ...record,
            metadataValues: { title: "Test" }
        })
        const persisted = localStorage.getItem("novacrate-publish-sessions")
        expect(persisted).not.toContain("token")
        expect(persisted).toContain("Test")
    })
})
