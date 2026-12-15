# Publish to Data Repositories — Architecture Plan

|             |                                                                |
| ----------- | -------------------------------------------------------------- |
| **Status**  | Proposed                                                       |
| **Date**    | 2026-11-12                                                     |
| **Related** | [Feature plan](./publish-plan.md)                              |
| **Scope**   | Editor Publish page, repository adapters, auth, DOI write-back |

## 1. Architectural goals

The design follows the same layered approach as the rest of NovaCrate:

- **Core layer** (`lib/core/`) remains the source of truth for RO-Crate metadata. Publishing must not add repository-specific concepts to it.
- **Persistence layer** (`lib/persistence/`) remains responsible for reading and writing crate files and archives.
- **Publishing layer** (new `lib/publishing/`) is an external integration layer. It depends on core and persistence interfaces but is not part of either.
- **UI** consumes a publishing service and repository descriptors. It must not import Zenodo-specific code.

The central rule: **Zenodo is an adapter, not a special case.** The Publish page is driven by repository capabilities and a metadata form schema.

### 1.1 Design principles

1. **Ports and adapters.** Repository integrations implement a stable interface. The service orchestrates; adapters translate.
2. **Capabilities over feature checks.** The UI asks “does this repository support drafts?” rather than “is this Zenodo?”.
3. **Explicit, irreversible actions.** Creating a record and publishing it are separate service calls. The final call is guarded by an explicit confirmation state.
4. **Never publish twice.** Draft IDs, publish results, and pending DOI write-backs are persisted before and after the irreversible call.
5. **Metadata provenance.** Every repository metadata value can be traced back to a crate entity/property or marked as missing/defaulted.
6. **Secrets stay out of state.** Access tokens live in a dedicated auth store with a narrow API and are never mixed into the publish session.
7. **Snapshot before upload.** The archive that is uploaded is generated from a saved crate snapshot; the review UI never mutates the crate while an upload is in progress.

## 2. System context

```mermaid
flowchart LR
    subgraph Browser
        UI[Publish page]
        Service[PublishingService]
        Registry[RepositoryRegistry]
        Source[CratePublishSource]
        Core[ICoreService\nMetadata / Context / Profiles]
        Persistence[ICrateService / IFileService\nIRepositoryService]
        Auth[A publishing auth store]
        Session[Publish session store]
        Adapter[Zenodo adapter]
        Transport[IRepositoryTransport]
    end

    subgraph Remote
        Zenodo[Zenodo REST API]
    end

    UI --> Service
    UI --> Session
    UI --> Auth
    Service --> Registry
    Registry --> Adapter
    Service --> Source
    Source --> Core
    Source --> Persistence
    Service --> Adapter
    Adapter --> Transport
    Transport --> Zenodo
    Service --> Session
```

## 3. Proposed module layout

```text
app/
  editor/[mode]/publish/
    layout.tsx                  # page metadata + PublishingProvider
    page.tsx                    # route entry
  api/publishing/
    oauth/[repository]/
      start/route.ts            # Phase 3: start OAuth flow
      callback/route.ts         # Phase 3: exchange code, establish session
      status/route.ts           # Phase 3: report connection status
    proxy/[repository]/[...path]/
      route.ts                  # Phase 3: optional same-origin proxy

components/
  publish/
    publish-page.tsx
    publish-sidebar-nav.tsx     # optional if the page uses a stepper
    repository-picker.tsx
    repository-auth-panel.tsx
    publish-preflight.tsx
    publish-metadata-form.tsx
    publish-confirmation.tsx
    publish-draft-panel.tsx
    publish-progress.tsx
    publish-success.tsx
    publish-error.tsx
    publish-resume-banner.tsx
  providers/
    publishing-provider.tsx

lib/
  publishing/
    types.ts                    # Shared types, descriptors, results, errors
    IDataRepository.ts          # Adapter contract
    IRepositoryAuthProvider.ts  # Auth contract
    IRepositoryTransport.ts     # HTTP transport contract
    IRepositoryMetadataMapper.ts
    RepositoryRegistry.ts
    PublishingService.ts
    CratePublishSource.ts
    errors.ts
    repositories/
      index.ts                  # Static registry of adapters
      zenodo/                   # Shared by Zenodo and institutional InvenioRDM instances
        InvenioRdmRepository.ts # Adapter class; configured per instance (baseUrl, vocabularies)
        InvenioRdmApiClient.ts
        InvenioRdmAuthProvider.ts
        InvenioRdmMetadataMapper.ts
        invenioRdmTypes.ts
        resourceTypeMap.ts
        instanceConfig.ts       # Modest: license/subject/resource_type vocabularies from config
        legacy/                 # Legacy deposit client, fallback only (§7.6)
          ZenodoLegacyApiClient.ts
      echo/                     # Development/test adapter
        EchoRepository.ts
  hooks/
    use-publishing.ts
    use-publish-preflight.ts
  state/
    publishing-auth-state.ts    # Tokens; sessionStorage by default
    publish-session-state.ts    # Non-sensitive flow state; per crate

tests/
  unit/lib/publishing/
  unit/components/publish/
  e2e/publish.test.ts
```

The exact file split can be adjusted during implementation, but the dependency rule must hold:

```text
components/publish  ->  lib/publishing  ->  lib/core + lib/persistence
components/publish  -X-> lib/publishing/repositories/zenodo
lib/publishing      -X-> React
```

`lib/publishing` must not import React or UI components. Repository descriptors may expose an icon **name** (string) or a `brand` key that the UI maps to a Lucide icon; they must not export React components.

## 4. Core contracts

### 4.1 Repository descriptor and capabilities

```ts
export type AuthMethod = "oauth2" | "personal-access-token"
export type UploadMode = "archive" | "individual-files" | "none"
export type VersioningMode = "none" | "new-version"

export interface RepositoryCapabilities {
    readonly drafting: boolean
    readonly versioning: VersioningMode
    readonly upload: UploadMode
    readonly authMethods: readonly AuthMethod[]
    readonly communitySelection: boolean
    readonly sandbox: boolean
}

export interface RepositoryDescriptor {
    readonly id: string
    readonly name: string
    readonly description: string
    readonly websiteUrl: string
    readonly documentationUrl?: string
    readonly brand: string
    readonly capabilities: RepositoryCapabilities
}
```

`drafting: false` does not mean “no staging”. It means the repository has no user-visible persistent draft. Adapters can still create an ephemeral upload session internally, but the UI will combine create → upload → publish behind one confirmation.

### 4.2 Adapter contract

```ts
export interface PublishContext {
    readonly repository: RepositoryDescriptor
    readonly session: AuthSession
    readonly transport: IRepositoryTransport
    readonly signal?: AbortSignal
}

export interface PublishInput {
    readonly metadata: RepositoryMetadataValues
    readonly version: string
    readonly upload: UploadSelection
}

export interface UploadSelection {
    readonly mode: "archive"
    readonly archive: Blob
    readonly fileName: string
}

export interface PublicationDraft {
    readonly id: string
    readonly url?: string
    readonly state: "draft" | "uploading" | "uploaded" | "published"
    readonly reservedDoi?: string
    readonly metadata: RepositoryMetadataValues
    readonly createdAt: string
    readonly updatedAt?: string
}

export interface PublishResult {
    readonly repositoryId: string
    readonly recordId: string
    readonly doi?: string
    readonly recordUrl?: string
    readonly version: string
    readonly publishedAt: string
}

export interface IDataRepository {
    readonly descriptor: RepositoryDescriptor
    readonly auth: IRepositoryAuthProvider
    readonly metadata: IRepositoryMetadataMapper

    createDraft(input: PublishInput, ctx: PublishContext): Promise<PublicationDraft>
    updateDraft(
        draftId: string,
        input: PublishInput,
        ctx: PublishContext
    ): Promise<PublicationDraft>
    uploadFiles(
        draftId: string,
        input: PublishInput,
        ctx: PublishContext,
        onProgress: ProgressListener
    ): Promise<void>
    publishDraft(draftId: string, ctx: PublishContext): Promise<PublishResult>
    discardDraft(draftId: string, ctx: PublishContext): Promise<void>
    getDraft?(draftId: string, ctx: PublishContext): Promise<PublicationDraft | null>
    resolvePublication?(
        identifier: string,
        ctx: PublishContext
    ): Promise<ExistingPublication | null>
}
```

Notes:

- `createDraft` must be safe to call for repositories without drafting. It returns a session identifier that `publishDraft` can use.
- `uploadFiles` is separate from `publishDraft` so the UI can show progress and so a failed upload does not publish.
- `getDraft` is optional; when absent, resuming simply restarts from metadata review.
- `resolvePublication` is for Phase 3 versioning and duplicate detection.

### 4.3 Authentication contract

```ts
export interface AuthSession {
    readonly repositoryId: string
    readonly method: AuthMethod
    readonly accessToken: string
    readonly refreshToken?: string
    readonly expiresAt?: number
    readonly scopes: readonly string[]
    readonly account?: {
        readonly id: string
        readonly displayName: string
        readonly email?: string
    }
}

export interface AuthValidation {
    readonly valid: boolean
    readonly account?: AuthSession["account"]
    readonly missingScopes?: readonly string[]
}

export interface IRepositoryAuthProvider {
    readonly repositoryId: string
    readonly methods: readonly AuthMethod[]

    getSession(): Promise<AuthSession | null>
    loginWithToken?(token: string): Promise<AuthSession>
    beginOAuth?(): Promise<void>
    completeOAuth?(params: URLSearchParams): Promise<AuthSession>
    refresh?(session: AuthSession): Promise<AuthSession>
    validate(session: AuthSession): Promise<AuthValidation>
    logout(): Promise<void>
}
```

The auth provider does not mutate crate state. It only produces and validates `AuthSession` objects.

### 4.4 Transport contract

```ts
export interface RepositoryRequest {
    readonly url: string
    readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
    readonly headers?: Record<string, string>
    readonly body?: BodyInit | null
    readonly signal?: AbortSignal
}

export interface IRepositoryTransport {
    request<T>(request: RepositoryRequest): Promise<T>
    upload(
        url: string,
        file: Blob,
        options: {
            headers?: Record<string, string>
            signal?: AbortSignal
            onProgress?: ProgressListener
        }
    ): Promise<void>
}
```

Two implementations are possible:

- **DirectTransport** (v1): browser `fetch`/`XMLHttpRequest` with `Authorization: Bearer <token>` to the repository API. Zenodo and the InvenioRDM demo instance currently send permissive CORS headers for the records/draft/file endpoints, so this is viable (verified on `zenodo.org`, `sandbox.zenodo.org`, `inveniordm.web.cern.ch`).
- **ProxyTransport** (Phase 3): calls a same-origin Next.js route that attaches an HttpOnly-cookie session server-side. Use this when the deployment wants tokens to stay out of JavaScript entirely.

Adapters are unaware of which transport is used.

### 4.5 Metadata mapper contract

```ts
export type MetadataFieldType =
    "text" | "textarea" | "date" | "select" | "creators" | "keywords" | "communities"

export interface MetadataFieldDescriptor {
    readonly key: string
    readonly label: string
    readonly description?: string
    readonly required: boolean
    readonly type: MetadataFieldType
    readonly options?: readonly { value: string; label: string }[]
    readonly defaultValue?: unknown
}

export interface RepositoryMetadataSchema {
    readonly fields: readonly MetadataFieldDescriptor[]
}

export type MetadataSource = "crate" | "default" | "user"

export interface MappedValue {
    readonly value: unknown
    readonly source: MetadataSource
    readonly confidence: "exact" | "derived" | "missing"
    readonly crateLocations?: readonly {
        entityId: string
        propertyName: string
        propertyIndex?: number
    }[]
}

export interface MetadataMappingResult {
    readonly schema: RepositoryMetadataSchema
    readonly values: Record<string, MappedValue>
    readonly issues: readonly RepositoryMetadataIssue[]
}

export interface RepositoryMetadataIssue {
    readonly field: string
    readonly severity: "error" | "warning"
    readonly message: string
}

export interface IRepositoryMetadataMapper {
    readonly schema: RepositoryMetadataSchema
    mapCrate(snapshot: CrateSnapshot): MetadataMappingResult
    toPayload(values: RepositoryMetadataValues): unknown
    validate(values: RepositoryMetadataValues): readonly RepositoryMetadataIssue[]
}
```

`RepositoryMetadataValues` is a plain object keyed by `MetadataFieldDescriptor.key`. The form UI iterates the schema; the adapter owns field-specific payload conversion. This is what makes a new repository mostly a data-mapping exercise rather than a UI project.

### 4.6 Crate snapshot and source

```ts
export interface CrateSnapshot {
    readonly crateId: string
    readonly metadata: ICrate
    readonly rawMetadata: string
    readonly rootEntity: IEntity
    readonly entities: readonly IEntity[]
    readonly specification?: RO_CRATE_VERSION
    readonly profiles: readonly {
        readonly name: string
        readonly uri: string
        readonly ready: boolean
    }[]
    readonly files: readonly PublishFileInfo[]
    readonly totalSize: number
}

export interface PublishFileInfo {
    readonly path: string
    readonly size: number
}

export interface ICratePublishSource {
    readonly crateId: string
    getSnapshot(): Promise<CrateSnapshot>
    getArchive(): Promise<Blob>
    savePendingChanges(): Promise<void>
    ensureVersion(version: string): Promise<void>
    applyPublishResult(result: PublishResult): Promise<void>
}
```

`CoreCratePublishSource` is the implementation. It composes:

- `ICoreService` for entities, context, and profiles.
- `ICrateService` for raw metadata.
- `IFileService` for file listing and sizes.
- `IRepositoryService.getCrateAs(crateId, "zip")` for the archive.
- `editorState`/`saveAllEntities` for pending editor changes.

It is constructed by `PublishingProvider`, not by adapters.

## 5. Publishing service and state machine

### 5.1 Service responsibilities

```ts
export class PublishingService {
    constructor(
        source: ICratePublishSource,
        registry: RepositoryRegistry,
        authStore: PublishingAuthStore,
        sessionStore: PublishSessionStore
    )

    getRepositories(): RepositoryDescriptor[]
    selectRepository(repositoryId: string): Promise<void>

    getAuthState(): PublishingAuthState
    connectWithToken(token: string): Promise<void>
    beginOAuth(): Promise<void>
    completeOAuth(params: URLSearchParams): Promise<void>
    disconnect(): Promise<void>

    getPreflight(): Promise<PublishPreflight>
    mapMetadata(): Promise<MetadataMappingResult>
    validateMetadata(values: RepositoryMetadataValues): RepositoryMetadataIssue[]

    createDraft(values: RepositoryMetadataValues): Promise<PublicationDraft>
    updateDraft(values: RepositoryMetadataValues): Promise<PublicationDraft>
    publishDraft(draftId: string): Promise<PublishResult>
    discardDraft(draftId: string): Promise<void>

    resume(): Promise<ResumeState | null>
    reset(): void
}
```

The service never touches React. It emits progress and state changes through an `Observable` (the same pattern used by `ICoreService` and persistence services) or exposes plain async methods that the hook mirrors into Zustand. The implementation should use the existing `Observable` class from `lib/core/impl/Observable.ts`.

### 5.2 State machine

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> repositorySelected: selectRepository
    repositorySelected --> authenticating: connect
    authenticating --> authenticated: success
    authenticating --> error: failure
    authenticated --> preflight: getPreflight
    preflight --> metadataReview: no blockers
    preflight --> blocked: blockers
    blocked --> preflight: fixed
    metadataReview --> ready: metadata valid
    metadataReview --> metadataReview: edit values
    ready --> creatingDraft: confirm
    creatingDraft --> draftReady: draft created
    creatingDraft --> error: failure
    draftReady --> uploading: upload
    uploading --> draftReady: uploaded
    uploading --> error: failure
    draftReady --> publishing: final confirmation
    publishing --> published: 202 with record body (InvenioRDM)
    publishing --> processing: 202 without record (async job)
    processing --> published: job completed
    processing --> error: timeout / failure
    published --> writingBack: apply result
    writingBack --> complete: DOI saved
    writingBack --> doiPending: write-back failed
    doiPending --> writingBack: retry
    complete --> [*]
    error --> repositorySelected: reset
```

`blocked` is a UI state, not a remote state. It covers validation blockers and missing required metadata.

`processing` is reserved for repositories whose publish call returns `202` without the final record in the body (RADAR jobs, Dataverse workflows). InvenioRDM's `202` includes the published record, so its adapters go straight to `published`. `processing` has an adapter-managed timeout; on timeout it returns to `draftReady` with a `network`/`conflict` error so the user can retry, never auto-publishing twice (§11).

### 5.3 Publish sequence (draft-capable repository)

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Page as PublishPage
    participant Service as PublishingService
    participant Source as CoreCratePublishSource
    participant Adapter as InvenioRdmRepository
    participant API as Zenodo API
    participant Core as ICoreService

    User->>Page: Select repository
    Page->>Service: selectRepository("zenodo")
    Service-->>Page: descriptor + capabilities

    User->>Page: Connect
    Page->>Service: connectWithToken(token)
    Service->>Adapter: auth.loginWithToken(token)
    Adapter->>API: GET /api/me (or instance identity endpoint)
    API-->>Adapter: account
    Service-->>Page: authenticated

    Page->>Service: getPreflight()
    Service->>Source: getSnapshot()
    Source->>Core: getEntities(), getContext(), getProfiles()
    Service-->>Page: preflight

    Page->>Service: mapMetadata()
    Service->>Adapter: mapper.mapCrate(snapshot)
    Service-->>Page: mapped values + issues

    User->>Page: Confirm
    Page->>Service: createDraft(values)
    Service->>Source: ensureVersion(version)
    Service->>Adapter: createDraft(input, ctx)
    Adapter->>API: POST /api/records
    Adapter->>API: POST /api/records/{id}/draft/pids/doi (reserve DOI)
    API-->>Adapter: draft + reserved DOI
    Service-->>Page: draft + draft URL

    User->>Page: Confirm draft publication
    Page->>Service: publishDraft(draftId)
    Service->>Source: getArchive()
    Service->>Adapter: uploadFiles(draftId, input, ctx, onProgress)
    Adapter->>API: POST .../draft/files (init)
    Adapter->>API: PUT .../draft/files/{key}/content
    Adapter->>API: POST .../draft/files/{key}/commit
    Adapter->>API: POST .../draft/actions/publish
    API-->>Adapter: published record + DOI
    Service->>Source: applyPublishResult(result)
    Source->>Core: updateEntity(root)
    Service-->>Page: published
```

For a repository without drafts, the UI calls `createDraft` → `uploadFiles` → `publishDraft` in one user-confirmed sequence. The service still uses the same states internally but may skip the `draftReady` pause.

## 6. Authentication design

### 6.1 Credential strategy

Both PATs and OAuth 2.0 access tokens are sent as `Authorization: Bearer <token>`. The adapter only sees an `AuthSession`.

**Version 1 (MVP): personal access tokens**

- The user creates a token in the repository UI: Zenodo issues scoped PATs (`deposit:write`, `deposit:actions`); plain InvenioRDM instances issue unscoped tokens from the user's "Applications" settings (§7.5).
- NovaCrate validates it with a cheap identity endpoint.
- Tokens are stored in `sessionStorage` by default and disappear when the browser session ends.
- An optional “Remember on this device” setting may persist the token in `localStorage`. It is off by default and shows a security warning.
- This is the most reliable path for self-hosted deployments because it requires no OAuth client registration or server-side secret.

**Phase 3: OAuth 2.0 authorization code**

- The deployment registers an OAuth client and configures a client ID and secret server-side.
- `GET /api/publishing/oauth/[repository]/start` creates a `state` value and (when supported) a PKCE verifier, stores them in a short-lived encrypted HttpOnly cookie, and redirects to the provider.
- `GET /api/publishing/oauth/[repository]/callback` validates `state`, exchanges the code server-side, and establishes a session.
- The browser never receives the client secret.
- The preferred way to keep tokens out of JavaScript is an HttpOnly session cookie plus `ProxyTransport`. The trade-off is that repository traffic, including uploads, passes through the NovaCrate server. Self-hosted deployments can handle this; hosted deployments must size the proxy accordingly.
- If the provider supports public clients and PKCE, a direct token hand-off can be offered as an alternative. This is an adapter/deployment option, not a requirement.

**Do not** put a client secret in `NEXT_PUBLIC_*` variables or in client-side code.

### 6.2 Auth store

```ts
interface PublishingAuthStore {
    sessions: Map<string, AuthSession> // keyed by repository id
    getSession(repositoryId: string): AuthSession | undefined
    setSession(session: AuthSession): void
    clearSession(repositoryId: string): void
    clearAll(): void
}
```

- Backed by a Zustand store with a custom `sessionStorage` storage adapter.
- The store must never be included in `publish-session-state`.
- On every remote write, the service checks `expiresAt` and calls `refresh` if possible.
- A `401` from any request clears the session for that repository and transitions the UI to `authenticating`.
- A `403` permission error keeps the session but explains what is missing (scoped token, role, or community policy) — see §7.5.

### 6.3 Threat model notes

| Threat                          | Mitigation                                                                                         |
| ------------------------------- | -------------------------------------------------------------------------------------------------- |
| XSS reads a stored token        | Session storage by default; no tokens in persisted session; future HttpOnly proxy mode.            |
| Token leaks through logs        | Central request helper redacts `Authorization`; error mapping never includes headers.              |
| Token leaks through URLs        | Tokens only in headers, never query parameters.                                                    |
| CSRF on OAuth callback          | `state` validation and short-lived cookie; PKCE where supported.                                   |
| Malicious redirect target       | Redirect URI is fixed by deployment config, not user input.                                        |
| Publishing someone else's crate | The crate is local; the user explicitly confirms. A future server-backed mode needs authorization. |

## 7. Zenodo adapter (InvenioRDM REST API)

### 7.1 Configuration

The Zenodo and institutional InvenioRDM adapters are the same class with an instance configuration:

```ts
export interface InvenioRdmInstanceConfig {
    readonly baseUrl: string // https://zenodo.org/api or https://sandbox.zenodo.org/api or an instance base
    readonly instanceId: string // "zenodo", "zenodo-sandbox", or an institutional instance id
    readonly name: string // shown in the repository picker
    readonly mode: "production" | "sandbox"
    readonly clientId?: string
    readonly redirectUri?: string
    readonly scopes: readonly string[] // Zenodo PAT scopes; institutional InvenioRDM tokens are usually unscoped (§7.5)
    readonly userAgent: string
}
```

Client-visible values can be exposed through `NEXT_PUBLIC_*`; the OAuth client secret and session encryption key stay server-only. An institutional InvenioRDM instance is the same adapter with a different `baseUrl` and `instanceId` (§12.1, §18.2).

### 7.2 API client

`ZenodoApiClient` (shared by Zenodo and institutional InvenioRDM instances) owns all HTTP details:

- Base URL and headers.
- Bearer token injection.
- `User-Agent: NovaCrate/<version> (+https://github.com/kit-data-manager/NovaCrate)`.
- JSON parsing and typed error mapping.
- Retry/backoff for `429` and transient `5xx`, honoring `Retry-After`.
- Request cancellation via `AbortSignal`.

Endpoints used in v1 (InvenioRDM REST API; see §7.6):

| Operation                 | Endpoint                                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Identity check            | `GET /api/me` (Zenodo) or `GET /api/users/me` (InvenioRDM)                                                           |
| Create draft              | `POST /api/records`                                                                                                  |
| Retrieve draft            | `GET /api/records/{id}/draft`                                                                                        |
| Update metadata           | `PUT /api/records/{id}/draft`                                                                                        |
| Reserve DOI               | `POST /api/records/{id}/draft/pids/doi`                                                                              |
| Remove reserved DOI       | `DELETE /api/records/{id}/draft/pids/doi`                                                                            |
| Init file upload          | `POST /api/records/{id}/draft/files` (array of `{ "key": ... }`)                                                     |
| Upload content            | `PUT /api/records/{id}/draft/files/{key}/content`                                                                    |
| Commit file               | `POST /api/records/{id}/draft/files/{key}/commit`                                                                    |
| Publish                   | `POST /api/records/{id}/draft/actions/publish` (returns `202`)                                                       |
| Discard draft             | `DELETE /api/records/{id}/draft`                                                                                     |
| New version               | `POST /api/records/{id}/versions` (Phase 3)                                                                          |
| File import (new version) | `POST /api/records/{id}/draft/actions/files-import` (Phase 3)                                                        |
| Submit for review         | `POST /api/records/{id}/draft/actions/submit-review` (communities, Phase 2/3)                                        |
| Options                   | `GET /api/vocabularies/resourcetypes`, `GET /api/vocabularies/licenses`, communities (runtime option lists, §18.4.5) |

The DOI is **not** reserved in the create-draft body. The draft is created without a PID and the DOI is reserved with a separate `POST /draft/pids/doi` call, so the draft carries no unused PID if publication is abandoned. The reserved DOI appears in the draft panel but is **not** written into the crate until the user confirms publication, avoiding an unregistered DOI in a crate that is never published.

### 7.3 Draft and publish flow

1. `POST /api/records` with `{ access, files: { enabled: true }, metadata }` (no `pids`).
2. Read `id` and `links.self`.
3. Reserve DOI: `POST /api/records/{id}/draft/pids/doi`; read `pids.doi.identifier`.
4. `PUT /api/records/{id}/draft` after the user edits metadata.
5. Upload the archive in three steps:
    - `POST /api/records/{id}/draft/files` with `[{ "key": "<crate>-v<version>.zip" }]` (init; creates a `pending` entry),
    - `PUT .../draft/files/<key>/content` with `Content-Type: application/octet-stream` (streams the ZIP),
    - `POST .../draft/files/<key>/commit` (finalizes; status becomes `completed`).
6. `POST /api/records/{id}/draft/actions/publish` → `202` with the published record body.
7. Read `id`, `pids.doi.identifier`, and `links.self_html` (record URL); map to `PublishResult`.

Upload progress comes from the content step only: `XMLHttpRequest.upload.onprogress` or a `fetch` stream with a progress wrapper, reported as a fraction of the archive size. Init and commit are quick JSON calls and are not counted toward progress. The archive is generated by the existing worker (`createCrateZip`) so the main thread does not block.

Publish returns `202` with the completed record in the response body (not a background job). Treat that response as the success result; the `processing` state in §5.2 is only needed when a repository's `202` does **not** include the final record (RADAR, Dataverse workflows).

### 7.4 Metadata mapping details

The mapper is a pure function over `CrateSnapshot`. It uses existing helpers:

- `getRootEntityID(entities)` to find the root.
- `findEntity(entities, id)` and `normalizeIdentifier` for references.
- `toArray` and `PropertyValueUtils` for single-vs-array values.
- `getEntityDisplayName` as a fallback for names.

Mapping rules:

| InvenioRDM field                 | Rule                                                                                                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `resource_type.id`               | `Dataset` → `dataset`; `SoftwareSourceCode`/`SoftwareApplication` → `software`; `ScholarlyArticle`/`Article` → `publication`; fallback `dataset`; validate against the instance vocabulary (§18.4.5)                                 |
| `title`                          | `root.name` as a single string; if missing, issue error                                                                                                                                                                              |
| `description`                    | `root.description`, then `root.abstract`; strip unsupported HTML; issue error if missing                                                                                                                                             |
| `creators` (person_or_org)       | `root.author` → each reference: `Person` → `{ type: "personal", family_name, given_name }` with `identifiers: [{ scheme: "orcid", identifier }]` and `affiliations: [{ name }]`; `Organization` → `{ type: "organizational", name }` |
| `publication_date`               | `root.datePublished` normalized to `YYYY-MM-DD`; fallback today                                                                                                                                                                      |
| `version`                        | `root.version` as string, or `"1"`                                                                                                                                                                                                   |
| `rights`                         | `root.license` → reference/URL/name; map via the instance license vocabulary; unknown → no value + issue                                                                                                                             |
| `access.record` / `access.files` | Default `public`; map from `root.conditionsOfAccess` when recognizable (`restricted`/`embargo`); user can override                                                                                                                   |
| `subjects`                       | `root.keywords` as string array                                                                                                                                                                                                      |
| `languages`                      | `root.inLanguage`; map common names/codes to RFC 5646 tags (`eng`, `deu`, …)                                                                                                                                                         |
| `communities`                    | User-selected; no inference; when a community requires review, `submit-review` before publish (Phase 2/3)                                                                                                                            |
| `related_identifiers`            | Optional: `root.citation` → relation `cites`; `root.isBasedOn` → `isDerivedFrom`; only when the value looks like a DOI/URL                                                                                                           |
| `contributors`                   | Optional: `root.contributor` → InvenioRDM `role.id` from the instance vocabulary; default `other`                                                                                                                                    |
| `publisher`                      | `root.publisher` when present; otherwise omit (instance may fill it)                                                                                                                                                                 |
| `custom_fields`                  | Instance-specific fields (for example F1000 or journal metadata); configured per instance, not inferred exhaustively                                                                                                                 |

Every field produces a `MappedValue` with `source` and `confidence`. The review form displays this next to the input.

### 7.5 Error mapping

| Repository response         | Service error kind | UI behavior                                                                                                             |
| --------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `401`                       | `auth`             | Clear session; show “Reconnect”.                                                                                        |
| `403` (permission)          | `auth-scope`       | Keep session; explain missing permission (role, community policy, or not-yet-approved token); link to account settings. |
| `400` with `errors[]`       | `metadata`         | Attach issues to form fields using `field` paths.                                                                       |
| `400` on `pids/doi` reserve | `conflict`         | DOI already exists on this draft; show the existing DOI and continue.                                                   |
| `404`                       | `not-found`        | Draft was deleted or expired; offer to start over.                                                                      |
| `409`                       | `conflict`         | Draft is being processed; show retry-after guidance.                                                                    |
| `429`                       | `rate-limit`       | Show wait time from `Retry-After`; automatic retry with backoff.                                                        |
| `5xx` / network             | `network`          | Keep draft; offer retry.                                                                                                |
| `AbortError`                | `cancelled`        | Return to draft panel; no error toast.                                                                                  |

Zenodo-issued PATs carry the legacy `deposit:write`/`deposit:actions` scopes; plain InvenioRDM tokens are typically unscoped and permission is a role decision. The adapter should not assume granular scopes (§6.1).

### 7.6 API generations: legacy deposit vs InvenioRDM REST API

Zenodo has run on InvenioRDM since October 2023. It exposes two API generations:

- **Legacy deposit API** — `https://zenodo.org/api/deposit/depositions`. Still supported and documented on `developers.zenodo.org`, but new features are only added to the new API and it is expected to be deprecated after a migration period. Keep this only as a fallback client.
- **InvenioRDM REST API** — `https://zenodo.org/api/records` (+ `/api/records/{id}/draft/...`), what the Zenodo UI itself uses and what institutional InvenioRDM instances expose. CORS is open on `zenodo.org` and `sandbox.zenodo.org` (verified).

**Decision**: the adapter targets the InvenioRDM REST API (as in §7.2–7.4). The legacy deposit API is kept only as a fallback client in `lib/publishing/repositories/zenodo/legacy` for deployments that need it during a transition. This gives institutional InvenioRDM support almost for free (§18.2) and matches where Zenodo is investing. Main mapping deltas if the legacy client is used:

| Legacy deposit API                              | InvenioRDM REST API                                                                                  |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `POST /deposit/depositions`                     | `POST /api/records`                                                                                  |
| `PUT /deposit/depositions/:id`                  | `PUT /api/records/{id}/draft`                                                                        |
| `PUT <bucket>/<filename>`                       | `POST /api/records/{id}/draft/files` → `PUT .../files/{key}/content` → `POST .../files/{key}/commit` |
| `POST /deposit/depositions/:id/actions/publish` | `POST /api/records/{id}/draft/actions/publish` (returns `202`)                                       |
| `prereserve_doi` in create body                 | `POST /api/records/{id}/draft/pids/doi` (reserve); `DELETE` to remove                                |
| `metadata.upload_type/publication_type`         | `metadata.resource_type.id` (instance vocabulary)                                                    |
| `metadata.creators[].name` ("Family, Given")    | `metadata.creators[].person_or_org` (structured personal/organizational)                             |

Everything else in this document (contracts, service, state machine, UI, error handling) is API-generation agnostic.

## 8. UI architecture

### 8.1 Route and navigation

- `app/editor/[mode]/publish/page.tsx` renders `<PublishPage />` and exports `metadata = makeStaticMetadata("Publish")`.
- `app/editor/[mode]/publish/layout.tsx` mounts `PublishingProvider`.
- `components/nav/nav-sidebar.tsx` adds the link after `context`:
    ```tsx
    <NavSidebarLink page="publish" name={"Publish"}>
        <UploadCloud className="size-5" />
    </NavSidebarLink>
    ```
- The link is rendered only when publishing is enabled and the current mode is not `iframe`. The capability check should use the presence of a file service/repository service, not only the path.
- Add a tour step in `components/tour/nova-tour.tsx` with `target: '[data-tour="nav-publish"]'`.

### 8.2 Component tree

```text
PublishPage
├── Metadata (page header)
├── PublishResumeBanner          (if a resumable draft exists)
├── PublishStepper               (repository → login → review → publish)
├── RepositoryPicker             (when no repository selected)
├── RepositoryAuthPanel          (when not authenticated)
├── PublishPreflight             (when authenticated)
│   ├── CrateSummary
│   ├── ProfileSummary
│   ├── ValidationSummary
│   └── VersionField
├── PublishMetadataForm          (schema-driven)
├── PublishConfirmation
├── PublishDraftPanel            (draft URL, upload status, discard)
├── PublishProgress              (upload/publish progress)
├── PublishError
└── PublishSuccess               (DOI, URL, citation)
```

The page should render one primary step at a time, but keep the summary visible. On wide screens, use a two-column layout: main content + sticky summary sidebar. On narrow screens, stack.

### 8.3 State and hooks

**`PublishingProvider`**

- Mounted inside `CoreProvider` and `PersistenceProvider`.
- Creates one `CoreCratePublishSource` per crate.
- Creates one `PublishingService` per page mount.
- Provides `{ service, registry }` via context.
- Disposes the service and aborts in-flight requests on unmount.

**`usePublishing()`**

- Returns the service and the current descriptor.
- Subscribes to service state/progress events and mirrors them into `publish-session-state`.
- Provides memoized callbacks for the page.

**`usePublishPreflight()`**

- Reads `editorState` for entities and unsaved changes.
- Reads `crateContext` for the RO-Crate version.
- Reads `core.getProfileService().getProfileHandlers()` for active profiles.
- Calls `useValidation().validateCrate()` once when the step becomes active.
- Reads `useValidationStore()` for results and `ranAtLeastOnce`.
- Returns `{ summary, validation, blockers, ready }`.

**`useCrateMutations()`**

- Used only for saving pending entity changes and the root entity after DOI write-back.
- Keeps the existing `isSaving`/toast behavior consistent with the rest of the editor.

**Session store**

```ts
interface PublishSessionRecord {
    crateId: string
    repositoryId?: string
    draftId?: string
    draftUrl?: string
    reservedDoi?: string
    step: PublishStep
    version: string
    metadataValues?: RepositoryMetadataValues
    publishedResult?: PublishResult
    doiWriteBackPending?: boolean
    updatedAt: string
}
```

- Stored per crate under a key such as `novacrate-publish-session:<crateId>`.
- Use `localStorage` for draft resumption across reloads; it contains no tokens.
- On page load, `resume()` reads the record, validates the draft with `adapter.getDraft` when available, and shows the resume banner.
- On a successful publish, keep the result until DOI write-back completes, then clear the draft fields but keep a small “last published” record for the success view.
- Use `BroadcastChannel` or `storage` events to keep multiple tabs in sync; a tab that observes a newer `updatedAt` must re-read before publishing.

### 8.4 Preflight implementation notes

```ts
const entities = editorState.getState().getEntities()
const rootId = getRootEntityID(entities)
const root = rootId ? findEntity(entities, rootId) : undefined

const total = entities.size
const dataEntities = [...entities.values()].filter(isDataEntity)
const metadataEntity = entities.get("ro-crate-metadata.json")
const contextual = total - dataEntities.length - (root ? 1 : 0) - (metadataEntity ? 1 : 0)

const version = root && typeof root.version === "string" ? root.version : "1"
const hasUnsavedChanges = editorState.getState().getHasUnsavedChanges()
```

Validation:

```ts
const validation = useValidation()
await validation.validateCrate()
// Results are in validation.resultStore; subscribe via useValidationStore()
```

Do not read `validation.resultStore` directly in render without a subscription; use the Zustand store hook so results update.

### 8.5 AI Assistant hand-off

Add a small shared state field for a pending prompt:

```ts
interface LayoutState {
    // ...
    pendingAIPrompt?: string
    setPendingAIPrompt(prompt?: string): void
}
```

- The Publish page's “Ask AI Assistant” button sets `pendingAIPrompt` and calls `setShowAIAssistant(true)`.
- `components/ai/input.tsx` reads `pendingAIPrompt` on mount/update, fills its local textarea state, and clears the pending prompt.
- The prompt names the missing fields and explicitly instructs the assistant not to invent values.
- The user reviews and sends the message manually.

This is intentionally a UI hand-off, not an API call, so no crate metadata leaves the browser without an explicit user action.

## 9. Core integration: version, date, and DOI write-back

### 9.1 Saving pending changes

The editor works on a local copy (`editorState.entities`) and persists to the core on save. Publishing must not read a stale core state.

`CoreCratePublishSource.savePendingChanges()`:

1. Read `editorState.getState().getChangedEntities()`.
2. If non-empty, call `saveAllEntities(changed)`.
3. Wait for the save to finish and verify there are no remaining changes.
4. If saving fails, abort the publish with a `write-back`/`save` error.

### 9.2 Version

`ensureVersion(version)`:

1. Find the root entity via `getRootEntityID`.
2. If `root.version` is already the desired single string, do nothing.
3. Otherwise clone the root entity and set `version`.
4. Save through `IMetadataService.updateEntity` or `useCrateMutations.saveEntity`.
5. Verify the root now contains the value before creating the archive.

### 9.3 Date

When the publication succeeds and the root has no `datePublished`, set it to `result.publishedAt.slice(0, 10)` (ISO date). If a value exists, keep it. This happens in the same write-back as the DOI.

### 9.4 DOI write-back algorithm

```ts
function normalizeDoi(value: string): string {
    return value
        .trim()
        .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
        .replace(/^doi:/i, "")
        .toLowerCase()
}

function applyDoi(root: IEntity, doi: string): IEntity {
    const doiValue = `https://doi.org/${doi}`
    const current = root.identifier

    if (current === undefined) {
        return { ...root, identifier: doiValue }
    }

    const values = Array.isArray(current) ? [...current] : [current]
    const alreadyPresent = values.some(
        (value) => typeof value === "string" && normalizeDoi(value) === normalizeDoi(doi)
    )

    if (!alreadyPresent) values.push(doiValue)
    return { ...root, identifier: values }
}
```

Rules:

- `@id` is never modified.
- The DOI is added to `identifier`, not to `sameAs` or `url` (those may be added in a future enhancement).
- Existing identifiers are preserved.
- Deduplication compares normalized DOI strings.
- The write-back goes through the normal entity save path so `useCoreSync` updates the editor state and persistence.
- If the write-back fails, persist `publishedResult` and `doiWriteBackPending = true` in the publish session and show a retry banner. The retry only repeats the local write-back, never the remote publish.

### 9.5 Existing DOI detection

On preflight, scan `root.identifier` for a DOI that looks like it belongs to the selected repository. If found:

- Show an informational banner: “This crate already contains a DOI. Publishing again creates a new record unless the repository supports new versions.”
- v1: require an explicit “Publish as new record” confirmation, or block if the deployment prefers. The behavior is adapter-configurable through `VersioningMode`.
- Phase 3: call `resolvePublication(doi)` and offer “Publish new version”.

## 10. Archive and file handling

- v1 uploads one ZIP archive generated by `IRepositoryService.getCrateAs(crateId, "zip")`.
- The archive contains `ro-crate-metadata.json` and all crate files, including the version and date changes made before generation.
- The archive is generated after `savePendingChanges()` and `ensureVersion()`.
- The ZIP is created in the OPFS worker, so the main thread stays responsive.
- The adapter receives an `UploadSelection` with the archive and a filename, for example `<crate-name>-v<version>.zip`.
- Individual-file upload is a future capability (`upload: "individual-files"`), not part of v1.
- If the persistence backend has no repository service (for example a future backend), the page shows “Publishing is not available for this storage backend” instead of failing mid-flow.

Transport specifics (InvenioRDM REST API):

- The archive goes through the draft file flow: init (`POST .../draft/files`), content (`PUT .../draft/files/{key}/content`, `application/octet-stream`), commit (`POST .../draft/files/{key}/commit`). This maps to `uploadFiles` in the adapter contract (§4.2).
- Progress is reported only from the content step; init and commit are small JSON calls. `onProgress` receives bytes transferred divided by the ZIP size (0–100%).

Memory considerations:

- Do not keep more than one archive `Blob` alive at a time.
- Release the archive reference after upload completes.
- For very large crates, the worker already handles ZIP generation; the upload should stream the blob rather than copy it into an ArrayBuffer.

## 11. Error taxonomy and recovery

```ts
export type PublishErrorKind =
    | "auth"
    | "auth-scope"
    | "validation"
    | "metadata"
    | "network"
    | "rate-limit"
    | "not-found"
    | "conflict"
    | "repository"
    | "write-back"
    | "cancelled"
    | "unknown"

export class PublishError extends Error {
    constructor(
        readonly kind: PublishErrorKind,
        message: string,
        readonly cause?: unknown,
        readonly retryable = false
    ) {
        super(message)
    }
}
```

The service throws `PublishError`; the page maps it to a UI state. Adapter-specific errors are wrapped, never leaked as raw objects.

Recovery rules:

- Preserve `draftId` before every upload.
- Preserve `publishedResult` immediately after a successful publish response.
- Do not clear the session until DOI write-back succeeds or the user explicitly dismisses the success screen.
- On reload, prefer resuming an existing draft over creating a new one.
- Discard only with explicit user action.

## 12. Registry and extensibility

### 12.1 Registry

```ts
export class RepositoryRegistry {
    constructor(private readonly repositories: readonly IDataRepository[]) {}
    getAll(): readonly IDataRepository[] { ... }
    get(id: string): IDataRepository | undefined { ... }
}
```

Registration is static in `lib/publishing/repositories/index.ts`: the same `InvenioRdmRepository` adapter class is instantiated per instance — Zenodo is one configured InvenioRDM instance, an institutional repository is another (each with its own base URL and vocabularies, §7.1). Per-instance entries are registered from deployment configuration; a future plugin system can replace the static factory without changing the service or UI.

```ts
export function createRepositoryRegistry(): RepositoryRegistry {
    return new RepositoryRegistry([
        new InvenioRdmRepository(zenodoInstanceConfig()) // Zenodo = one InvenioRDM instance
        // new InvenioRdmRepository(invenioRdmInstanceConfig()) // institutional instance; same adapter
    ])
}
```

No runtime plugin loading in v1.

### 12.2 Adding a repository

1. Create `lib/publishing/repositories/<name>/`.
2. Implement `IDataRepository`, `IRepositoryAuthProvider`, and `IRepositoryMetadataMapper`.
3. Add a `RepositoryDescriptor` with accurate capabilities.
4. Implement the HTTP client using `IRepositoryTransport`; do not call `fetch` from UI components.
5. Add mapping fixtures and a contract test.
6. Register the adapter in `lib/publishing/repositories/index.ts`.
7. If the adapter needs a custom field type, extend `MetadataFieldType` and the form renderer; otherwise no UI changes are required.

### 12.3 Contract test suite

Create `tests/unit/lib/publishing/repository-contract.ts` with a reusable suite:

```ts
export function describeRepositoryContract(
    name: string,
    createRepository: () => IDataRepository,
    fakeTransport: IRepositoryTransport
) {
    // descriptor shape
    // auth required before writes
    // metadata validation reports missing fields
    // create/upload/publish/discard sequence
    // publish result contains record id and optional DOI
    // error wrapping
}
```

This is the main defense against adapter drift.

## 13. Security and privacy

- **Token storage**: `sessionStorage` by default; optional `localStorage` opt-in with a warning. Never include tokens in `publish-session-state`.
- **Transport**: HTTPS only; reject non-HTTPS repository base URLs in production.
- **Headers**: central redaction in the API client and error mapper.
- **OAuth**: fixed redirect URI, `state` validation, PKCE where supported, server-side code exchange.
- **Content**: uploaded ZIP is generated from the user's own crate. Do not upload arbitrary files selected outside the crate.
- **Metadata**: the review form shows exactly what will be sent. No hidden fields.
- **AI Assistant**: user-triggered only; the prompt is reviewed before sending. The assistant can edit crate metadata, but repository form fields remain user-controlled in v1.
- **Logging**: log repository ID, operation, status code, and request ID; never log tokens, full metadata payloads, or file contents.
- **Tokens in error messages**: error mapping strips request headers and query strings.

## 14. Configuration

| Variable                          | Scope           | Purpose                                                                                               |
| --------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_PUBLISHING_ENABLED`  | client + server | Master switch for the Publish page and nav entry.                                                     |
| `NEXT_PUBLIC_ZENODO_MODE`         | client          | `production` or `sandbox`; selects the default API base URL.                                          |
| `NEXT_PUBLIC_ZENODO_API_BASE_URL` | client          | Optional explicit API base URL (for a proxy, test instance, or an institutional InvenioRDM instance). |
| `ZENODO_OAUTH_CLIENT_ID`          | server          | OAuth client ID for Phase 3.                                                                          |
| `ZENODO_OAUTH_CLIENT_SECRET`      | server          | OAuth client secret; never exposed to the browser.                                                    |
| `ZENODO_OAUTH_REDIRECT_URI`       | server          | Fixed callback URL registered with Zenodo.                                                            |
| `PUBLISHING_SESSION_SECRET`       | server          | Encrypts/signs the OAuth state and session cookies.                                                   |
| `PUBLISHING_PROXY_ENABLED`        | server          | Enables `ProxyTransport` for OAuth-connected deployments.                                             |

Add these to `docs/deployment.md` and `.env.example` when implementation starts.

Deployment notes:

- Without `NEXT_PUBLIC_PUBLISHING_ENABLED=true`, the page and nav item are hidden.
- PAT mode requires no server configuration.
- OAuth mode requires the deployment to register an OAuth client with Zenodo and set the redirect URI.
- Sandbox mode requires a separate Zenodo Sandbox account and token; its DOIs use the `10.5072` prefix.

## 15. Testing strategy

### 15.1 Unit tests

- `ZenodoMetadataMapper` (the largest test surface):
    - complete crate,
    - missing title/description/creators/license,
    - Person and Organization authors,
    - ORCID and affiliation extraction,
    - array vs. single values,
    - unknown license,
    - `resource_type.id` derivation,
    - date normalization,
    - language mapping.
- DOI write-back utility: string, array, duplicate, URL vs. bare DOI, missing/array version.
- `PublishingService` state transitions and guard conditions.
- Auth expiry, refresh, and `401` handling.
- InvenioRDM API error mapping.
- Publish session serialization/resume.
- Registry lookup and contract suite.

### 15.2 Integration tests

- Use a fake `IRepositoryTransport` that records requests and returns canned Zenodo responses.
- Verify the exact request sequence and payloads for draft → upload → publish.
- Simulate failure at each step and assert recovery state.
- Verify that the archive is generated after version/date changes and before upload.

### 15.3 E2E tests

- Playwright with `page.route` to stub Zenodo endpoints (no real network in CI).
- Full happy path and the most important failure paths.
- Assert that the DOI is visible in the Entity Editor after publishing.
- Optional nightly sandbox test with a dedicated token in CI secrets.

### 15.4 Manual test checklist

- Zenodo Sandbox: token without `deposit:actions` (Zenodo-issued PAT) shows a permission error; on plain InvenioRDM instances a token for an account without publish permission does the same.
- Token expiry mid-flow prompts reconnect without losing the draft.
- Reload during upload resumes the draft.
- Large crate (for example 100 MB) shows progress and does not freeze the UI.
- Cancel during upload returns to the draft panel and leaves the draft usable.
- DOI write-back failure can be retried after a simulated storage failure.

## 16. Architecture decision records (summary)

| ADR | Decision                                                                                                                     | Rationale                                                                                                                                                                   |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Put publishing in `lib/publishing`, not `lib/core`.                                                                          | Keeps external repository concerns out of the RO-Crate domain layer.                                                                                                        |
| 2   | Use a capability-driven adapter contract, not repository conditionals in the UI.                                             | Adding a repository should not touch the Publish page.                                                                                                                      |
| 3   | Upload a single RO-Crate ZIP in v1.                                                                                          | Preserves the crate as one artifact and reuses the existing export worker.                                                                                                  |
| 4   | Write the DOI to `root.identifier` after publishing.                                                                         | Matches the requirement and keeps `@id` stable.                                                                                                                             |
| 5   | PAT first, OAuth 2.0 as a deployment-configured enhancement.                                                                 | Zenodo OAuth client registration is not available to every deployment.                                                                                                      |
| 6   | Keep tokens in a dedicated auth store, separate from the publish session.                                                    | Limits accidental logging/persistence and simplifies redaction.                                                                                                             |
| 7   | Drive the metadata form from an adapter-owned schema.                                                                        | Avoids a Zenodo-specific form and makes new adapters cheaper.                                                                                                               |
| 8   | Persist draft state per crate; never auto-publish after a reload.                                                            | Recovery without sacrificing explicit confirmation.                                                                                                                         |
| 9   | Register federated repositories as configured instances, not static global entries.                                          | Dataverse, InvenioRDM, and RADAR are per-institution services; Zenodo is the only single global default.                                                                    |
| 10  | RADAR is reachable only through `ProxyTransport` and a proxy-session auth method, not the direct-browser PAT path.           | RADAR rejects cross-origin requests, and its token exchange needs client credentials that must not reach the browser.                                                       |
| 11  | Target the InvenioRDM REST API for the Zenodo adapter and share that implementation with institutional InvenioRDM instances. | Zenodo has run on InvenioRDM since October 2023; the legacy deposit API is maintained but new features land only on the records API, making InvenioRDM support nearly free. |

## 17. Open technical questions

1. **OAuth 2.0 viability with Zenodo**: confirm whether the deployment's Zenodo OAuth client supports the authorization-code flow and whether PKCE is available. If not, PAT remains the default and OAuth stays behind a deployment flag.
2. **Proxy vs. direct transport for OAuth**: if the server proxies uploads, verify Next.js route-handler streaming behavior for multi-hundred-megabyte archives in the target deployment.
3. **DOI value format in `identifier`**: confirm bare DOI vs. resolvable DOI URL. The implementation should centralize this in one utility so it can change without touching adapters.
4. **Metadata form scope**: v1 covers required Zenodo fields plus a small optional set. Confirm whether communities and related identifiers are required for the first release.
5. **New-version behavior**: confirm the UX for a crate that already has a DOI before Phase 3.
6. **Second adapter**: research to date (§18) recommends Dataverse as the next adapter after Zenodo, followed by RADAR once the Phase 3 proxy/auth infrastructure exists.

## 18. Repository compatibility assessment (Dataverse, InvenioRDM, RADAR)

Research date: 2026-11-24. This section summarizes how the Zenodo-oriented design transfers to Dataverse, InvenioRDM, and RADAR. All three fit the adapter/capability model; the gaps listed in §18.4 are contract extensions, not redesigns.

### 18.1 Dataverse

Dataverse is open-source software deployed as many independent installations (for example `demo.dataverse.org` as a public test instance). The adapter contract maps cleanly onto its Native API.

| Capability              | Dataverse                                                                            | Notes                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Authentication          | API token in `X-Dataverse-key` header; identity check `GET /api/users/:me`           | `authMethods: ["personal-access-token"]`; no OAuth client flow for API access |
| Draft                   | `drafting: true`; new datasets are created in `DRAFT` state with a reserved PID      | `createDraft` → `POST /api/dataverses/{alias}/datasets`                       |
| Metadata update         | `PUT /api/datasets/:persistentId/versions/:draft`                                    |                                                                               |
| File upload             | `POST /api/datasets/:persistentId/add` (multipart)                                   | Single ZIP file in v1; set `tabIngest: false` on the file                     |
| Publish                 | `POST /api/datasets/:persistentId/actions/:publish?type=major`                       | May respond `202` when workflows/indexing run                                 |
| Discard draft           | `DELETE /api/datasets/{id}/versions/:draft`                                          |                                                                               |
| DOI                     | `persistentId` assigned at creation; DOI or Handle depending on the installation     | Adapter must detect non-DOI PIDs (see §18.4.7)                                |
| Versioning              | Same-dataset minor/major publishing                                                  | `VersioningMode "new-version"` in Phase 3                                     |
| Communities/collections | Dataset must be created inside a _Dataverse collection_ (mandatory target selection) | Maps to the generalized destination capability (§18.4.3)                      |
| Sandbox                 | `demo.dataverse.org` (test PID prefix `10.5072`)                                     |                                                                               |
| Curation                | `submitForReview` when the user lacks publish permission                             | Likely Phase 2/3 enhancement                                                  |

**Transport/CORS**: verified against `demo.dataverse.org` — preflights on dataset creation, publish, and file-add paths return `Access-Control-Allow-Origin: *` and allow `X-Dataverse-key`. Documentation badges CORS only on read endpoints, so behavior must be verified per installation before enabling `DirectTransport`; `ProxyTransport` remains the fallback. `S3 direct upload` (`/api/datasets/{id}/edit-media/upload`) exists for large files and is future work.

**Metadata**: native JSON (`datasetVersion.metadataBlocks.citation.fields`). Required fields include title, author, **contact email**, description, and **subject**; email and subject have no RO-Crate default, so the review form is mandatory. Licenses are an installation-controlled list (`PUT /api/datasets/{id}/license`), so the SPDX→license mapping must be fetched from the instance, not shipped statically. Dataverse can expose its own metadata schema/blocks API, which fits the schema-driven form approach.

### 18.2 InvenioRDM (institutional)

InvenioRDM is the open-source platform that has powered Zenodo since October 2023. Institutional InvenioRDM instances (for example `inveniordm.web.cern.ch`, EUDAT B2INST, Knowledge Commons Works) expose the same records REST API; the adapter is largely shared with Zenodo (see §7.6).

| Capability     | InvenioRDM                                                                                                                                                    | Notes                                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Authentication | Bearer personal access token generated in the user's "Applications" settings                                                                                  | `authMethods: ["personal-access-token"]`; identity endpoint is instance-dependent (for example a user resource or `GET /api/me`) |
| Draft          | `drafting: true`; `POST /api/records` creates a draft; `PUT`/`GET /api/records/{id}/draft`; `DELETE /api/records/{id}/draft` discards                         | `createDraft` → `POST /api/records`                                                                                              |
| DOI            | Reserve with `POST /api/records/{id}/draft/pids/doi` (registered at publish; `DELETE` removes); own external DOI via `pids.doi.provider = "external"`         | DOI returned in `pids.doi` after publishing                                                                                      |
| File upload    | Three-step per file: `POST /api/records/{id}/draft/files` (init, `{key}`), `PUT .../draft/files/{filename}/content`, `POST .../draft/files/{filename}/commit` | Single ZIP file in v1; also supports URL-fetch and multipart                                                                     |
| Publish        | `POST /api/records/{id}/draft/actions/publish` → `202`                                                                                                        |                                                                                                                                  |
| Discard draft  | `DELETE /api/records/{id}/draft` (published record untouched)                                                                                                 |                                                                                                                                  |
| Versioning     | New version: `POST /api/records/{id}/versions`; import previous files: `POST /api/records/{id}/draft/actions/files-import`                                    | `VersioningMode "new-version"`                                                                                                   |
| Communities    | Optional per instance (some instances require a community before publishing); review via `POST /api/records/{id}/draft/actions/submit-review`                 | Reuses the Zenodo community capability                                                                                           |
| Sandbox        | Zenodo sandbox (`sandbox.zenodo.org`); other instances per deployment                                                                                         |                                                                                                                                  |

**Transport/CORS**: verified `zenodo.org`, `sandbox.zenodo.org`, and `inveniordm.web.cern.ch` all answer cross-origin preflights with `Access-Control-Allow-Origin: *` and allow the `Authorization` header (rate-limit headers exposed). `DirectTransport` is viable for typical instances; verify per instance, `ProxyTransport` as fallback.

**Shared Zenodo base**: because Zenodo is an InvenioRDM deployment, the Zenodo adapter's auth provider, file upload, error handling, and most of the metadata mapper apply to institutional instances unchanged. The per-instance deltas are the base URL, the `resource_type` vocabulary, license/community configuration, and any custom fields. This is the strongest argument for the instance-aware registry (§18.4.1).

**Metadata**: JSON model close to DataCite: `metadata.title`, `description`, `creators[].person_or_org` (personal/organizational, family/given name, ORCID identifiers, ROR affiliations), `resource_type.id`, `publication_date`, `publisher`, `access.record`/`access.files` (public/restricted/embargo), license/rights, subjects, related identifiers, funding. Most fields map from RO-Crate; `resource_type` and license values are instance-controlled lists (§18.4.5).

### 18.3 RADAR (FIZ Karlsruhe)

RADAR is a service operated by FIZ Karlsruhe for German research institutions (`radar-service.eu`; test system `test.radar-service.eu`). Repository objects live in a Contract → Workspace hierarchy.

| Capability              | RADAR                                                                                                                                                    | Notes                                                       |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Authentication          | Custom token exchange: `POST /api/tokens` with `clientId + clientSecret + redirectUrl + userName + userPassword`; refresh via `POST /api/tokens/refresh` | New `AuthMethod` (§18.4.2); client secret stays server-side |
| Draft                   | `drafting: true`; datasets start in `PENDING` (private) state                                                                                            | `POST /api/workspaces/{workspaceId}/datasets`               |
| Metadata                | Descriptive metadata is DataCite-4.4-based **XML** (RDDM schema, currently v9.3); validate with `GET /api/datasets/{id}/metadata/validate`               | `toPayload` renders XML, not JSON                           |
| DOI                     | Reserve with `POST /api/datasets/{id}/doi` (PENDING only); DOI present after publishing                                                                  |                                                             |
| File upload             | `POST {INGEST_URL}/upload/{datasetId}/ingest` (zip/tar/tar.gz) — **unpacked server-side**; single file: `/upload/{datasetId}/file`                       | Requires an empty dataset; progress is pull-based           |
| Publish                 | `POST /api/datasets/{id}/publish` — asynchronous server job (minutes); irreversible                                                                      | Requires curator or contract-admin role                     |
| Archive (non-public)    | `POST /api/datasets/{id}/archive` — assigns a RADAR identifier (not a DOI)                                                                               | Separate archival flow; not needed for v1 publication       |
| Versioning              | None; only post-publish metadata corrections (`/metadata-correction`, `release`)                                                                         | `VersioningMode "none"`                                     |
| Communities/collections | Dataset must be created inside a _workspace_ (mandatory target selection)                                                                                | Maps to the generalized destination capability (§18.4.3)    |
| Sandbox                 | `test.radar-service.eu`                                                                                                                                  | Requires separate credentials and a test workspace          |

**Transport/CORS**: verified `test.radar-service.eu` returns `403 Invalid CORS request` on cross-origin preflight. **`DirectTransport` is not viable; RADAR requires `ProxyTransport`.** Combined with the client-secret token flow, RADAR cannot ship on the v1 direct-browser PAT path — it belongs after the Phase 3 proxy/auth work. Note that an OAuth client must be requested from RADAR staff (`info@radar-service.eu`) before a deployment can integrate.

**Async operations**: ingests and publishes run as server-side jobs. Progress comes from polling `GET /upload/{entityId}/progress` (404 means the job finished); publishing completes when the dataset state reaches `PUBLISHED`. The adapter emits `onProgress` from polling; the state machine needs a `processing` state (§18.4.4).

**Upload semantics differ from Zenodo**: the archive is unpacked into the dataset, so the record's content becomes the crate's payload files (including `ro-crate-metadata.json`), not a deposited archive bundle. This is a product decision to confirm before implementation (exclude the metadata file? upload the crate root or only its payload?). Quota and name checks exist (`GET /api/datasets/{id}/canupload`).

**Metadata**: 10 required RDDM fields, several without RO-Crate defaults (publisher, rightsHolder, productionYear, publicationYear, subjectArea, resource, rights). ORCID/ROR/GND references map well from RO-Crate entities. Rights and subject are controlled lists from RADAR.

### 18.4 Required architecture extensions

1. **Instance-aware registry.** Dataverse, InvenioRDM, and RADAR are federated, per-institution services; Zenodo is a single global instance. `RepositoryDescriptor`s must support per-configured-instance coordinates (base URL, mode, default target) while the registry remains config-driven.
2. **Additional `AuthMethod`.** Add a proxy-session/"credentials" method for RADAR-style token exchange (client secret + user credentials handled server-side). Dataverse and InvenioRDM continue with `personal-access-token`.
3. **Destination selection capability.** Generalize `communitySelection` to a destination concept with cardinality and requiredness: Dataverse collection (required), RADAR workspace (required), InvenioRDM community (optional, sometimes required by the instance), Zenodo community (optional).
4. **Async job handling.** Add a `processing`/`pending` transition to the state machine for pull-mode progress (RADAR ingest/publish, Dataverse `202` and InvenioRDM `202` publishes) with adapter-managed polling and timeouts.
5. **Runtime-controlled option lists.** Licenses, subjects, resource types, and rights are installation-defined lists on Dataverse, InvenioRDM, and RADAR; add an optional adapter method to load select options at runtime instead of static maps.
6. **Compound metadata field types.** Dataverse and RADAR need repeated structured fields (Dataverse nested metadata blocks, RADAR DataCite-style contributors/funding) beyond `creators`/`keywords`; InvenioRDM's `person_or_org` creators/affiliations fit the existing `creators` type. Extend `MetadataFieldType` per the plan's existing note.
7. **PID type awareness.** Dataverse can mint Handles instead of DOIs. The DOI write-back and existing-DOI detection must tolerate non-DOI PIDs (report or block per adapter/deployment choice).

### 18.5 Recommended sequencing

- **Zenodo adapter targets the InvenioRDM REST API, and an institutional InvenioRDM adapter is the lowest-cost second repository**: since Zenodo runs on InvenioRDM (see §7.6), the institutional adapter is largely a configuration package (base URL, `resource_type`/license vocabularies) over the Zenodo implementation.
- **Dataverse** as a distinct adapter: its API-token auth, draft cycle, and single-ZIP upload mirror Zenodo's flow, and direct browser transport works on installations that enable CORS (verify per instance). Its required contact/subject fields make it a good stress test of the review-form contract.
- **RADAR** after the Phase 3 proxy/auth work: it is proxy-only, has a non-standard token flow, and requires an OAuth client from FIZ Karlsruhe. The XML metadata mapper and pull-mode progress should be built as adapter-local code.

## 19. Implementation checklist

- [ ] Add docs links to `docs/README.md`.
- [ ] Add route, nav entry, tour step, and feature flag.
- [ ] Add `lib/publishing/types.ts`, contracts, registry, and `EchoRepository`.
- [ ] Add `publish-session-state` and `publishing-auth-state`.
- [ ] Add `CoreCratePublishSource` and `PublishingProvider`.
- [ ] Add preflight and validation integration.
- [ ] Add Zenodo/InvenioRDM REST API client (`/api/records`), auth provider, and metadata mapper.
- [ ] Add metadata review form and confirmation/draft UI.
- [ ] Add archive upload with progress and cancellation.
- [ ] Add DOI write-back and retry banner.
- [ ] Add unit, contract, integration, and E2E tests.
- [ ] Add deployment and user documentation.
