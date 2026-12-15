"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Metadata } from "@/components/Metadata"
import { usePublishing } from "@/components/providers/publishing-provider"
import { usePublishPreflight } from "@/lib/hooks/use-publish-preflight"
import { usePublishSessionStore } from "@/lib/state/publish-session-state"
import { PublishError } from "@/lib/publishing/errors"
import {
    MappedValue,
    MetadataMappingResult,
    PublishProgress as PublishProgressState,
    PublishResult,
    PublishStep,
    RepositoryMetadataIssue,
    RepositoryMetadataValues
} from "@/lib/publishing/types"
import { PublishStepper, PublishStage } from "./publish-stepper"
import { RepositoryPicker } from "./repository-picker"
import { RepositoryAuthPanel } from "./repository-auth-panel"
import { PublishPreflight } from "./publish-preflight"
import { PublishMetadataForm } from "./publish-metadata-form"
import { PublishConfirmation } from "./publish-confirmation"
import { PublishDraftPanel } from "./publish-draft-panel"
import { PublishProgress } from "./publish-progress"
import { PublishSuccess } from "./publish-success"
import { PublishErrorPanel } from "./publish-error"
import { PublishResumeBanner } from "./publish-resume-banner"

type ReviewStage = "preflight" | "form" | "confirmation" | "draft"

const ASYNC_STEPS: PublishStep[] = [
    "creatingDraft",
    "uploading",
    "publishing",
    "processing",
    "published",
    "writingBack"
]

const ASYNC_LABELS: Partial<Record<PublishStep, string>> = {
    creatingDraft: "Creating draft…",
    uploading: "Uploading files…",
    publishing: "Publishing…",
    processing: "The repository is processing the record…",
    published: "Published — saving the DOI to your crate…",
    writingBack: "Saving the DOI to your crate…"
}

/**
 * The Publish page shell (plan §5.1–5.11). Renders one primary step at a time,
 * driven by the {@link PublishingService} state machine plus a small local
 * review-stage state for the metadata form/confirmation sub-views.
 */
export function PublishPage() {
    const { service, state } = usePublishing()
    const crateId = service.getCrateId()

    const preflight = usePublishPreflight()

    const record = usePublishSessionStore((store) => store.records[crateId])
    const [resumeOffered, setResumeOffered] = useState(false)
    const [stage, setStage] = useState<ReviewStage>("preflight")
    const [mapping, setMapping] = useState<MetadataMappingResult | null>(null)
    const [values, setValues] = useState<RepositoryMetadataValues | null>(null)
    const [progress, setProgress] = useState<PublishProgressState | undefined>(undefined)
    const mappingStarted = useRef(false)

    const step = state.step
    const repository = service.getCurrentRepositoryDescriptor()
    const draft = service.getDraft()
    const result: PublishResult | undefined = service.getPublishResult()
    const error = state.error

    useEffect(() => {
        const remove = service.events.addEventListener("progress-changed", setProgress)
        return remove
    }, [service])

    // Offer resume once a persisted session for this crate is present (also
    // after persist rehydration), but only while the flow has not started yet.
    useEffect(() => {
        if (record) setResumeOffered(true)
    }, [record])

    // Keep the review stage in sync with the state machine.
    useEffect(() => {
        switch (step) {
            case "authenticated":
                setStage("preflight")
                break
            case "metadataReview":
                setStage("form")
                break
            case "draftReady":
                setStage("draft")
                break
        }
    }, [step])

    // Auto-extract metadata whenever the review form is shown (fresh arrival,
    // resume, or "Edit metadata" from a resumed draft) and no mapping exists yet.
    useEffect(() => {
        const needsMapping = step === "metadataReview" || (step === "draftReady" && stage === "form")
        if (needsMapping && !mapping && !mappingStarted.current) {
            mappingStarted.current = true
            service
                .mapMetadata()
                .then((mapped) => {
                    setMapping(mapped)
                    setValues(unwrap(mapped.values))
                })
                .catch(() => {
                    mappingStarted.current = false
                })
        }
    }, [mapping, service, stage, step])

    const selectRepository = useCallback(
        async (repositoryId: string) => {
            await service.selectRepository(repositoryId)
            setResumeOffered(false)
        },
        [service]
    )

    const continueToReview = useCallback(async () => {
        const mapped = await service.mapMetadata()
        setMapping(mapped)
        setValues(unwrap(mapped.values))
    }, [service])

    const validateValues = useCallback(
        (next: RepositoryMetadataValues): RepositoryMetadataIssue[] =>
            service.validateMetadata(next),
        [service]
    )

    const handleRestart = useCallback(() => {
        service.reset()
        setMapping(null)
        setValues(null)
        setStage("preflight")
        setResumeOffered(false)
    }, [service])

    const handleResume = useCallback(async () => {
        await service.resume()
        setResumeOffered(false)
    }, [service])

    const handleCreateDraft = useCallback(async () => {
        if (!values) return
        try {
            await service.createDraft(values)
        } catch {
            // The service transitions to the error step.
        }
    }, [service, values])

    const handleUpdateDraft = useCallback(async () => {
        if (!values) return
        try {
            await service.updateDraft(values)
            setStage("draft")
        } catch {
            // The service transitions to the error step.
        }
    }, [service, values])

    const handlePublish = useCallback(() => {
        const draftId = service.getDraft()?.id
        if (draftId) void service.publishDraft(draftId).catch(() => {})
    }, [service])

    const handleDiscard = useCallback(async () => {
        const draftId = service.getDraft()?.id
        if (!draftId) return
        try {
            await service.discardDraft(draftId)
            setStage("form")
        } catch {
            // The service transitions to the error step.
        }
    }, [service])

    const handleRetryFromError = useCallback(async () => {
        const repositoryId = state.repositoryId ?? repository?.id
        if (repositoryId) await service.selectRepository(repositoryId)
    }, [repository?.id, service, state.repositoryId])

    const handleFormContinue = useCallback(() => {
        setStage("confirmation")
    }, [])
    const handleFormBack = useCallback(() => {
        setStage("preflight")
    }, [])
    const handleConfirmationBack = useCallback(() => {
        setStage("form")
    }, [])
    const handleEditMetadata = useCallback(() => {
        setStage("form")
    }, [])

    const stepperStage = useMemo<PublishStage>(() => {
        if (!repository) return "Repository"
        if (step === "repositorySelected" || step === "authenticating") return "Login"
        if (step === "authenticated") return "Review"
        if (stage === "form" || stage === "confirmation") return "Review"
        return "Publish"
    }, [repository, stage, step])

    let content: React.ReactNode

    if (step === "error" && error) {
        const retryable = ["auth", "network", "rate-limit", "repository", "unknown"].includes(
            error.kind
        )
        content = (
            <PublishErrorPanel
                error={error}
                result={result}
                onRetry={retryable ? () => void handleRetryFromError() : undefined}
                onRestart={handleRestart}
            />
        )
    } else if (step === "doiPending") {
        const doiError =
            error ?? new PublishError("write-back", "The DOI has not been saved to the crate yet.", undefined, true)
        content = (
            <PublishErrorPanel
                error={doiError}
                result={result}
                onRetry={() => void service.retryDoiWriteBack()}
                onRestart={handleRestart}
            />
        )
    } else if (step === "complete" && result) {
        content = <PublishSuccess result={result} descriptor={repository} onRestart={handleRestart} />
    } else if (ASYNC_STEPS.includes(step)) {
        content = (
            <PublishProgress progress={progress} stepLabel={ASYNC_LABELS[step] ?? "Working…"} />
        )
    } else if (step === "draftReady" && draft && stage === "draft") {
        content = (
            <PublishDraftPanel
                descriptor={repository!}
                draft={draft}
                onPublish={handlePublish}
                onDiscard={() => void handleDiscard()}
                onEditMetadata={handleEditMetadata}
            />
        )
    } else if (stage === "confirmation" && mapping && values) {
        content = (
            <PublishConfirmation
                descriptor={repository!}
                values={values}
                summary={preflight.summary}
                onCreate={() => void handleCreateDraft()}
                onBack={handleConfirmationBack}
            />
        )
    } else if (stage === "form" && mapping && values) {
        content = (
            <PublishMetadataForm
                mapping={mapping}
                values={values}
                onChange={setValues}
                validate={validateValues}
                onContinue={draft ? () => void handleUpdateDraft() : handleFormContinue}
                onBack={handleFormBack}
                busy={step === "metadataReview" && !mapping}
            />
        )
    } else if (repository && step === "repositorySelected") {
        content = (
            <RepositoryAuthPanel
                descriptor={repository}
                session={service.getAuthSession() ?? undefined}
                onConnect={(token) => service.connectWithToken(token)}
                onDisconnect={() => service.disconnect()}
                onBack={() => void service.selectRepository(repository.id)}
            />
        )
    } else if (repository && (step === "authenticated" || stage === "preflight")) {
        content = <PublishPreflight preflight={preflight} onContinue={continueToReview} />
    } else {
        content = (
            <RepositoryPicker repositories={service.getRepositories()} onSelect={selectRepository} />
        )
    }

    return (
        <div className="bg-background rounded-lg overflow-hidden border h-full">
            <Metadata page="Publish" />

            <div className="pl-4 text-sm h-10 flex items-center border-b bg-accent">
                <span className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-primary" />
                    Publish
                </span>
            </div>

            <div className="p-4 pt-3 space-y-4 overflow-y-auto h-[calc(100%-theme(spacing.16))]">
                <PublishStepper stage={stepperStage} />

                {resumeOffered && record && (
                    <PublishResumeBanner
                        record={record}
                        onResume={handleResume}
                        onReset={handleRestart}
                    />
                )}

                {content}
            </div>
        </div>
    )
}

function unwrap(mapped: Record<string, MappedValue>): RepositoryMetadataValues {
    return Object.fromEntries(
        Object.entries(mapped).map(([key, entry]) => [key, structuredClone(entry.value)])
    )
}
