# Publish to Data Repositories — Feature Plan

|                    |                                                |
| ------------------ | ---------------------------------------------- |
| **Status**         | Draft for review                               |
| **Date**           | 2026-11-12                                     |
| **Related**        | [Architecture plan](./publish-architecture.md) |
| **Target release** | NovaCrate 1.15                                 |
| **Feature owner**  | TBD                                            |

## 1. Summary

NovaCrate can create, edit, validate, and export RO-Crates, but it cannot publish a crate to a data repository. Users currently have to export the crate, switch to Zenodo (or another repository), create a record manually, re-enter metadata that already exists in the crate, upload the archive, and finally copy the DOI back into the crate.

The **Publish** feature closes this loop. It adds a Publish page to the editor that:

- lets the user select a supported data repository,
- checks or establishes an OAuth 2.0 based login,
- runs a preflight check (validation, profiles, RO-Crate version, entity counts),
- ensures the root entity has a version,
- maps RO-Crate metadata into the repository's metadata format for review,
- supports a draft-then-publish workflow where the repository allows it,
- publishes the crate, and
- writes the resulting DOI into the root entity's `identifier` property.

The implementation must be repository-agnostic. Zenodo is the first adapter, not a hard-coded special case.

## 2. Goals

| ID  | Goal                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------ |
| G1  | Publish the currently open crate to Zenodo without leaving NovaCrate.                                              |
| G2  | Make adding another data repository an adapter task, not a UI or service rewrite.                                  |
| G3  | Support OAuth 2.0 style authentication and personal access tokens (PATs), with tokens handled safely.              |
| G4  | Give the user a clear preflight overview before anything is uploaded.                                              |
| G5  | Use a draft-first workflow for repositories that support drafts, with an explicit second confirmation.             |
| G6  | Extract repository metadata from the RO-Crate as accurately as possible and make gaps visible and fixable.         |
| G7  | Add the published DOI to the root entity's `identifier`, never to `@id`.                                           |
| G8  | Make the flow recoverable: network errors, reloads, expired tokens, and failed DOI write-back must not lose state. |
| G9  | Keep the feature usable and testable in local/self-hosted deployments, including Zenodo Sandbox.                   |

## 3. Non-goals (for the first release)

- Editing or versioning an already published record from inside NovaCrate. The data model and adapter contract should allow it later, but v1 focuses on first publication.
- Managing repository accounts, organizations, or community memberships.
- A full repository metadata editor for every field the repository supports. v1 covers the fields required to publish and the most valuable optional fields.
- Publishing from IFrame mode. The Publish page requires a writable file service and top-level navigation for OAuth; it is hidden in IFrame mode in v1.
- Replacing the existing export/download flow.
- Server-side storage of crates. NovaCrate remains a client-side editor with a stateless Next.js backend.
- Automatic, unattended publishing. A human must confirm every irreversible action.

## 4. Users and use cases

### 4.1 Personas

- **Researcher**: has a crate with data files and metadata. Wants a citable DOI with minimal manual work.
- **Data steward**: prepares crates for a repository and needs to see validation and metadata gaps before publishing.
- **Self-hosted administrator**: runs NovaCrate for an institution and needs to configure repository endpoints, OAuth clients, and sandbox mode.

### 4.2 Primary use cases

1. **First publication to Zenodo**: connect with a Zenodo token, review the crate, create a draft, review it on Zenodo, publish it, and get the DOI written back into the crate.
2. **Fix metadata before publishing**: the crate is valid, but the repository requires a license or creator that the crate does not contain. The user fixes it in the review form or asks the AI Assistant for help with the crate metadata.
3. **Recover from a failed publish**: the upload fails halfway through or the browser reloads. The user resumes the existing draft instead of starting over.
4. **Publish to a second repository**: a future adapter (for example an institutional InvenioRDM instance) appears in the repository picker with no changes to the Publish page.

## 5. User experience

### 5.1 Entry point

Add a **Publish** item to the navigation sidebar directly after **Profiles & Context**.

- Icon: `UploadCloud` or `Rocket` from `lucide-react`.
- Tooltip: “Publish”.
- Route: `/editor/[mode]/publish`.
- `data-tour="nav-publish"` and a matching tour step.
- Hidden when publishing is disabled by deployment configuration, in IFrame mode, or when the current persistence layer has no file service.

The page uses the same shell as the existing editor pages:

- `Metadata` page header with the title “Publish”.
- `bg-background rounded-lg overflow-hidden border h-full`.
- Section header row with an icon and the page name.

### 5.2 Flow overview

```mermaid
flowchart TD
    A[Open Publish page] --> B[Select repository]
    B --> C{Logged in?}
    C -- No --> D[Connect / enter token]
    C -- Yes --> E[Preflight]
    D --> E
    E --> F{Blocking issues?}
    F -- Yes --> G[Fix validation or metadata]
    G --> E
    F -- No --> H[Review mapped metadata]
    H --> I[Confirm publication]
    I --> J{Repository supports drafts?}
    J -- Yes --> K[Create draft]
    K --> L[Review draft on repository]
    L --> M[Confirm draft publication]
    J -- No --> M
    M --> N[Upload and publish]
    N --> O[Write DOI to root.identifier]
    O --> P[Success]
```

### 5.3 Step 1 — Repository selection

A card/list of available repositories. Each card shows:

- Name and short description.
- Capability badges: “Draft”, “DOI”, “Sandbox”, “Communities”.
- Connection state: “Not connected”, “Connected as …”, or “Token expired”.
- A primary action: “Select”.

Only one repository can be selected at a time. Selecting a different repository resets the repository-specific metadata review but keeps the user's crate untouched.

The repository list comes from a registry, not from hard-coded JSX.

### 5.4 Step 2 — Authentication

When the selected repository has no valid login:

- Show a short explanation of why a login is needed and which permissions are requested.
- Offer the methods the repository supports:
    - **OAuth 2.0**: “Connect with Zenodo” (when the deployment has an OAuth client configured).
    - **Personal access token**: paste a token, with a link to the repository's token creation page.
- Validate the login immediately by calling a lightweight identity endpoint (for Zenodo: `GET /api/me`; for plain InvenioRDM: `GET /api/users/me` or the instance's user resource).
- Show the connected account name when available.
- Provide “Disconnect” and “Reconnect” actions.
- On expiry or `401`, clear the session and return to this step with an explanatory message.
- Explain required permissions. Zenodo-issued tokens carry the legacy `deposit:write` and `deposit:actions` scopes — a token without `deposit:actions` can create drafts and upload files but cannot publish. Plain InvenioRDM tokens are unscoped; permission is an account role decision (§5.9).

OAuth 2.0 and PAT are alternative credential sources for the same bearer-token transport. The UI and the rest of the flow are identical.

### 5.5 Step 3 — Preflight

The preflight is shown inline, not in a modal. It combines crate information and validation.

#### Crate information

| Item             | Source                                                                 |
| ---------------- | ---------------------------------------------------------------------- |
| Entity count     | Total entities, with a breakdown: root, data (file/folder), contextual |
| Active profiles  | `root.conformsTo` and the names of loaded `IProfileHandler` instances  |
| RO-Crate version | `crateContext.specification`                                           |
| Files            | Number of files and total size, when available                         |
| Unsaved changes  | `editorState.getHasUnsavedChanges()`                                   |

#### Validation overview

- Run crate validation explicitly when the preflight opens (`useValidation().validateCrate()`), then show the results from `useValidationStore()`.
- Group results by severity: errors, warnings, soft warnings, info.
- Show a short summary (“3 errors, 7 warnings”) and an inline list of issues using the existing `ValidationResultLine` component.
- Link to the existing Validation Drawer for full details.
- Re-run validation after the user fixes something, or provide a “Refresh validation” button.

#### Validation policy

| Condition                            | Behavior                                                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Unsaved metadata changes             | Block until the user clicks “Save changes” (uses `saveAllEntities`).                                         |
| Validation errors                    | Block publishing by default. An advanced “Publish anyway” flow requires explicit acknowledgment.             |
| Validation warnings / soft warnings  | Require an acknowledgment checkbox.                                                                          |
| Missing repository-required metadata | Block until the review form is complete.                                                                     |
| No files in the crate                | Warning; allow publishing only after explicit confirmation.                                                  |
| Profiles still loading               | Show a loading state; do not present a misleading profile list.                                              |
| Unsupported/unknown RO-Crate context | Show the existing context warning from the Profiles & Context page; block if metadata cannot be interpreted. |

Validation results are advisory for the repository but mandatory for user confidence. The repository's own metadata validation is a separate, hard gate in the metadata review step.

#### Version

The root entity must have a `version`.

- If `root.version` is missing or empty, prefill `"1"`.
- If it contains multiple values or a non-string value, show a warning and ask the user to provide a single string.
- The value is persisted to the root entity when the user proceeds from preflight.
- The same value is sent to the repository and included in the crate archive.

#### Date

If the root entity has no `datePublished`, set it to the publication date (ISO 8601 `YYYY-MM-DD`) when the publish is confirmed. Do not overwrite an existing value.

### 5.6 Step 4 — Metadata review

Each repository expects its own metadata format. The adapter maps the RO-Crate into a repository-specific draft and exposes a review form.

For every field, show:

- The extracted value.
- Where it came from (for example “Root entity → `name`” or “Author → ORCID”).
- A confidence/source marker: exact, derived, default, or missing.
- Whether it is required.
- An inline editor for corrections.

The form must make missing required fields impossible to miss. A summary at the top lists blockers, for example:

> Missing required metadata: `creators`, `license`

#### AI Assistant assistance

When fields are missing or clearly incomplete, show:

> Some required metadata could not be extracted from your crate. You can fill it in here, or ask the AI Assistant to help complete the crate metadata.

The “Ask AI Assistant” action:

1. Opens the AI Assistant sidebar.
2. Pre-fills the chat input with a prompt that names the missing fields and instructs the assistant not to invent information.
3. Does **not** send the prompt automatically.

The assistant edits the RO-Crate, not the repository form. After the user saves the crate changes, the publish page re-maps the metadata.

### 5.7 Step 5 — Confirmation

A confirmation screen shows:

- Repository and target environment (production or sandbox).
- Title, creators, license, access (record/files), version, and file count/size.
- A link to the repository's terms.
- A clear statement that publishing is public and permanent.
- A required checkbox: “I understand that this record will be publicly available and cannot be deleted.”
- Primary action: “Create draft” (if drafts are supported) or “Publish now”.

For repositories without drafting, this is the only confirmation. For repositories with drafting, this creates a private draft.

### 5.8 Step 5a — Draft

When the repository supports drafts:

1. Create the draft with the reviewed metadata.
2. Upload the crate archive to the draft.
3. Show the draft URL and a checklist: metadata saved, files uploaded, DOI reserved (if the repository does this).
4. Give the user the option to open the draft on the repository, update the metadata in NovaCrate, or discard the draft.
5. Require a second explicit confirmation before publishing: “Publish draft”.

The draft is not public. The user can leave the page and resume later.

### 5.9 Step 5b — Repository metadata extraction details

The mapping must be best-effort and transparent. It never silently invents values. For Zenodo/InvenioRDM (REST API, see architecture §7.4), the initial mapping is:

| InvenioRDM field                 | RO-Crate source                                                                                                                                                                                          |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resource_type.id`               | Root `@type`: `Dataset` → `dataset`, `SoftwareSourceCode`/`SoftwareApplication` → `software`, `ScholarlyArticle`/`Article` → `publication`; fallback `dataset`; validate against the instance vocabulary |
| `title`                          | Root `name`                                                                                                                                                                                              |
| `description`                    | Root `description`; fallback to `abstract`; otherwise missing                                                                                                                                            |
| `creators`                       | Root `author` references → `Person` / `Organization` entities, mapped into `person_or_org` (family/given or name) with ORCID identifiers and affiliation names                                           |
| `publication_date`               | Root `datePublished`; fallback to today                                                                                                                                                                  |
| `version`                        | Root `version`; fallback `"1"`                                                                                                                                                                           |
| `rights`                         | Root `license` reference, URL, or name, mapped to an instance license vocabulary ID                                                                                                                      |
| `access.record` / `access.files` | Default `public`; user can choose restricted or embargoed                                                                                                                                                |
| `subjects`                       | Root `keywords`                                                                                                                                                                                          |
| `languages`                      | Root `inLanguage`; mapped to an RFC 5646 tag (`eng`, `deu`, …) when possible                                                                                                                             |
| `communities`                    | User selection; not inferred from the crate; may trigger `submit-review` when a community requires review                                                                                                |
| `related_identifiers`            | Optional heuristics from `citation` (`cites`), `isBasedOn` (`isDerivedFrom`); user-editable                                                                                                              |
| `contributors`                   | Optional mapping from `contributor` references, with a `role.id` from the instance vocabulary                                                                                                            |
| `publisher`                      | Root `publisher` when present; otherwise omitted                                                                                                                                                         |

Fields that cannot be mapped are marked as missing. Unknown licenses are not guessed: the user must choose one.

### 5.10 Step 6 — Publish and DOI write-back

After the final confirmation:

1. Save any pending crate changes.
2. Ensure `version` and `datePublished` are set on the root entity.
3. Generate the crate archive (`IRepositoryService.getCrateAs(crateId, "zip")`).
4. Upload the archive to the repository.
5. Publish the record/draft.
6. Read the DOI from the response.
7. Write the DOI into the root entity's `identifier` property.
8. Show success with the DOI, the public URL, and a “Copy citation” action.

The DOI write-back must be idempotent:

- If `identifier` is a string, convert it to an array containing the old value and the DOI.
- If it is an array, append the DOI only if it is not already present.
- Normalize comparisons by stripping `https://doi.org/` and `doi:`.
- Never modify `@id`.
- If the write-back fails after a successful publish, keep the published DOI in the publish session and show a persistent “Retry saving DOI” banner. Never publish again automatically.

### 5.11 Success, cancellation, and recovery

- **Success**: DOI, record URL, version, repository, publication date, and a copyable citation; link to open the record.
- **Discard draft**: asks for confirmation, calls the repository's discard endpoint if available, and clears the local session.
- **Network failure**: show a retry action; keep the draft ID and uploaded-file state.
- **Expired token**: show “Reconnect” and resume from the current step after login.
- **Browser reload**: offer to resume an existing draft for the current crate.
- **Multiple tabs**: last state wins; a stale tab must re-read the session before publishing and must not publish twice.

## 6. Functional requirements

| ID     | Requirement                                                                                            |
| ------ | ------------------------------------------------------------------------------------------------------ |
| PUB-01 | Add the Publish route and navigation entry after Profiles & Context.                                   |
| PUB-02 | Provide a repository registry with descriptors and capabilities.                                       |
| PUB-03 | Check authentication on entering the repository step and before every remote write.                    |
| PUB-04 | Support OAuth 2.0 and personal access tokens through one auth abstraction.                             |
| PUB-05 | Show entity counts, active profiles, RO-Crate version, and validation results inline.                  |
| PUB-06 | Ensure the root entity has a `version`, defaulting to `"1"`.                                           |
| PUB-07 | Map crate metadata into repository-specific metadata with provenance and missing-field reporting.      |
| PUB-08 | Block publishing when required repository metadata is missing.                                         |
| PUB-09 | Create a draft first when the repository supports it; require a second confirmation before publishing. |
| PUB-10 | Upload the crate as a ZIP archive in v1.                                                               |
| PUB-11 | Show upload and publish progress, with cancel/retry where safe.                                        |
| PUB-12 | Write the DOI to `root.identifier`, never `@id`, idempotently.                                         |
| PUB-13 | Persist draft/session state per crate so publishing can resume after a reload.                         |
| PUB-14 | Never store access tokens in the publish session or log them.                                          |
| PUB-15 | Hide or disable the feature cleanly when it is not configured or when running in IFrame mode.          |
| PUB-16 | Offer AI Assistant help when metadata is missing, without sending anything automatically.              |
| PUB-17 | Provide a sandbox mode for Zenodo to test the flow without publishing real records.                    |

## 7. Non-functional requirements

- **Security**: no client secrets in `NEXT_PUBLIC_*` variables; no tokens in URLs, logs, error messages, or persisted publish session records; OAuth state validation; HTTPS-only remote calls.
- **Reliability**: every remote write is retryable; publish is never repeated automatically after a successful response; draft IDs are persisted before upload.
- **Performance**: do not load the full crate archive into memory twice; reuse the existing worker-based ZIP creation; show progress for uploads over a few megabytes.
- **Accessibility**: all steps keyboard-accessible; form fields labeled; status changes announced; confirmation dialogs focus-trapped; no color-only severity indication.
- **Extensibility**: adding a repository must not require changes to the Publish page, the publishing service, or the core layer.
- **Compatibility**: works in the `full` editor mode; Publish is hidden in `iframe` mode.

## 8. Repository behavior matrix

| Capability              | Zenodo (v1)                                      | Future adapter requirements                  |
| ----------------------- | ------------------------------------------------ | -------------------------------------------- |
| Authentication          | PAT; OAuth 2.0 when configured                   | Must expose at least one method              |
| Draft                   | Yes                                              | `capabilities.drafting = true`               |
| Publish directly        | Yes, after draft                                 | Supported via the same contract              |
| File upload             | Single ZIP                                       | ZIP or individual files                      |
| DOI                     | Yes                                              | Return `doi` and `doiUrl` in `PublishResult` |
| Versioning              | Future                                           | `capabilities.versioning = "new-version"`    |
| Communities/collections | Optional                                         | `capabilities.communitySelection = true`     |
| Sandbox                 | Yes                                              | Adapter-specific configuration               |
| Metadata format         | InvenioRDM record metadata (DataCite-style JSON) | Adapter-owned mapper and form schema         |

## 9. Phased delivery

### Phase 0 — Foundations (1–2 days)

- Add both documents and update the docs index.
- Add the Publish route, page shell, and navigation entry.
- Add the repository registry, descriptors, and a fake “Echo” repository for UI development.
- Add the publish session state store and shared UI state.
- Add feature flag and IFrame gating.

**Exit criteria**: the page opens, lists repositories, and walks through the steps with a fake adapter; no network access yet.

### Phase 1 — Zenodo MVP (4–6 days)

- Zenodo API client and typed errors.
- PAT authentication and identity validation (`GET /api/me` on Zenodo, `GET /api/users/me` on InvenioRDM).
- Zenodo metadata mapper and minimal required-field review form.
- Draft creation, ZIP upload, publish, and DOI extraction.
- DOI write-back to `root.identifier`.
- Zenodo Sandbox support.

**Exit criteria**: a test crate can be published to Zenodo Sandbox end-to-end; the DOI is present in the root entity; no duplicate DOI on retry.

### Phase 2 — UX and resilience (3–5 days)

- Full metadata review form with provenance and missing-field states.
- AI Assistant prompt hand-off.
- Resume-after-reload and draft recovery.
- Retry, discard, expired-token, and DOI-write-back failure handling.
- Validation policy polish (warnings acknowledgment, advanced override).
- Accessibility pass.

**Exit criteria**: interrupted publishing can be resumed; a failed DOI write-back can be retried without re-publishing; all states have clear copy.

### Phase 3 — OAuth 2.0 and versioning (5–8 days)

- Server routes for OAuth start/callback/token exchange.
- Session/proxy strategy for deployments that register an OAuth client.
- New-version flow for records that already have a DOI.
- Contract tests for a second repository adapter.

**Exit criteria**: OAuth-configured deployment can connect without a PAT; publishing a new version of an existing record works in Zenodo Sandbox.

### Phase 4 — Second repository and hardening (5–10 days)

- Implement one non-Zenodo adapter (for example an InvenioRDM instance).
- Contract test suite across adapters.
- Load/performance test with a larger crate.
- Deployment documentation and administrator guide.

## 10. Test plan

### Unit tests

- Zenodo metadata mapping: complete crate, missing creators, missing license, organization authors, ORCID/affiliation, multiple values, unknown license.
- DOI write-back: string identifier, array identifier, existing DOI, DOI URL vs bare DOI, duplicate publish retry.
- Version normalization: missing, empty, array, non-string.
- State machine transitions and guards.
- Auth session expiry and refresh behavior.
- InvenioRDM/Zenodo error mapping: 400 field errors, 401, 403 permissions, 404, 409, 429.
- Publish session persistence and resume.
- Registry lookup and capability reporting.

### Contract tests

Every adapter must pass the same suite:

- Has a descriptor with a unique ID and capabilities.
- Requires authentication before remote writes.
- Can create a draft/upload session.
- Can report metadata issues before uploading.
- Returns a `PublishResult` with a DOI when the repository supports DOIs.
- Can discard an unpublished draft.
- Never returns success without a repository record ID.

### Integration tests

- Mock Zenodo API with `fetch`/`XMLHttpRequest` stubs.
- Draft → upload → publish → DOI write-back.
- Failure after upload but before publish; resume path.
- Failure after publish but before DOI write-back; retry path.

### E2E tests (Playwright)

- The Publish nav item opens the page and the repository picker.
- PAT login against a stubbed Zenodo API.
- Preflight shows entity counts, profiles, RO-Crate version, and validation.
- Missing required metadata blocks publishing.
- Draft creation requires a second confirmation.
- Successful publish writes the DOI to `root.identifier`.
- Resume banner appears after a simulated reload with an existing draft.
- IFrame mode does not show the Publish nav item.

Optionally, a nightly job against Zenodo Sandbox using a dedicated test account and token.

## 11. Risks and mitigations

| Risk                                              | Impact | Mitigation                                                                                    |
| ------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------- |
| Zenodo OAuth client registration/PKCE limitations | High   | Ship PAT first; keep OAuth behind deployment configuration; verify the flow with Zenodo.      |
| CORS or API behavior changes                      | Medium | Isolate all HTTP calls in the adapter; add an optional server proxy transport.                |
| Large crate uploads exhaust memory or time out    | High   | Reuse worker-based ZIP creation; stream uploads; add progress and resumable drafts.           |
| Tokens exposed through XSS or logs                | High   | Session storage by default; no tokens in logs or URLs; OAuth server-side exchange in Phase 3. |
| Repository rejects metadata                       | Medium | Field-level mapping, validation, clear error surfacing, draft review before publish.          |
| DOI write-back fails after publish                | Medium | Persist pending DOI, show retry banner, never re-publish automatically.                       |
| Duplicate records due to retries or multiple tabs | High   | Persist draft ID before upload, idempotent publish flow, stale-tab guard.                     |
| Orphaned drafts                                   | Low    | “Discard draft” action and periodic cleanup guidance.                                         |
| RO-Crate version/profile changes during review    | Medium | Take a snapshot at preflight; re-run checks when the crate changes; warn on invalidation.     |

## 12. Open questions

1. **DOI representation**: store the bare DOI (`10.5281/zenodo.123`) or the resolvable DOI URL (`https://doi.org/10.5281/zenodo.123`) in `identifier`? Recommendation: resolvable URL, with a normalized comparison for deduplication.
2. **Validation override**: should errors always block, or should an advanced override allow publishing with acknowledged errors? Recommendation: block by default; allow override only for non-repository-critical errors.
3. **OAuth client ownership**: does the hosted NovaCrate instance register its own Zenodo OAuth client, or does each self-hosted deployment register one? This affects redirect URIs and documentation.
4. **OAuth session strategy**: HttpOnly cookie plus server proxy vs. short-lived token returned to the browser. The architecture plan recommends the proxy for Phase 3.
5. **Upload format**: a single RO-Crate ZIP vs. individual files. Recommendation: ZIP in v1; individual files as an adapter capability later.
6. **Already-published crate**: block re-publishing, create a new record, or offer “new version” in v1? Recommendation: detect the existing DOI and block with a roadmap message; implement new version in Phase 3.
7. **AI Assistant scope**: should the assistant be allowed to fill repository-specific form fields directly, or only improve the crate metadata? Recommendation: crate metadata only in v1; repository fields stay user-controlled.
8. **Second repository**: decided — support **Zenodo and institutional InvenioRDM** (the Zenodo adapter targets the InvenioRDM REST API, so an institutional instance is a config-level adapter; see [architecture §18](./publish-architecture.md#18-repository-compatibility-assessment-dataverse-inveniordm-radar)). Dataverse is planned next, RADAR after the Phase 3 proxy/auth work.

## 13. Acceptance criteria

- [ ] The Publish page is reachable from the navigation sidebar after Profiles & Context.
- [ ] A user can connect to Zenodo with a PAT and see the connected account.
- [ ] The preflight shows entity counts, active profiles, RO-Crate version, and validation results inline.
- [ ] The root entity gets `version: "1"` if no version exists, and the value is editable.
- [ ] Missing repository-required metadata is visible and blocks publishing.
- [ ] A Zenodo draft is created before publication and requires a second confirmation.
- [ ] A successful publish writes the DOI to `root.identifier` and does not change `@id`.
- [ ] Repeating the publish action or retrying a failed write-back never creates a duplicate DOI entry.
- [ ] Access tokens are not written to the publish session, localStorage (by default), logs, or URLs.
- [ ] A reload during the draft phase offers to resume the draft.
- [ ] Adding a fake second adapter requires no changes to the Publish page or publishing service.
- [ ] The existing unit, E2E, lint, and typecheck commands pass.
