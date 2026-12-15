"use client"

import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { PublishError, PublishErrorKind } from "@/lib/publishing/errors"
import { PublishResult } from "@/lib/publishing/types"
import { AlertCircle, ExternalLink, RefreshCw, RotateCcw } from "lucide-react"

const KIND_TITLES: Partial<Record<PublishErrorKind, string>> = {
    auth: "Authentication failed",
    "auth-scope": "Missing required permissions",
    validation: "The crate cannot be published",
    metadata: "Repository metadata is incomplete",
    network: "Network error",
    "rate-limit": "Rate limit reached",
    "not-found": "Not found",
    conflict: "A record with this identifier already exists",
    repository: "Repository error",
    "write-back": "Could not save the publication result",
    cancelled: "Publishing was cancelled"
}

/**
 * Error view (plan §5.11 + §11). For failed DOI write-backs (`mode = "doiPending"`)
 * labels the primary action as a save-back retry — never a re-publish.
 */
export function PublishErrorPanel({
    error,
    result,
    onRetry,
    onRestart
}: {
    error: PublishError
    result?: PublishResult
    onRetry?: () => void
    onRestart?: () => void
}) {
    const isDoiPending = error.kind === "write-back"
    const kindTitle = KIND_TITLES[error.kind] ?? "Publishing failed"

    return (
        <div className="max-w-xl space-y-4">
            <Alert variant="destructive">
                <AlertCircle />
                <AlertTitle>{isDoiPending ? "Publication succeeded, DOI not saved yet" : kindTitle}</AlertTitle>
                <AlertDescription>{error.message}</AlertDescription>
            </Alert>

            {isDoiPending && result?.doi && (
                <p className="text-sm text-muted-foreground">
                    Your record {result.recordId} was published with DOI{" "}
                    <span className="text-foreground">{result.doi}</span>. The DOI could not be
                    written to the crate yet — saving it again will not create anything new.
                </p>
            )}

            <div className="flex flex-wrap gap-2">
                {onRetry && (
                    <Button onClick={onRetry} variant={isDoiPending ? "default" : "outline"}>
                        <RefreshCw className="size-4 mr-1" />
                        {isDoiPending ? "Retry saving DOI" : "Try again"}
                    </Button>
                )}
                {isDoiPending && result?.recordUrl && (
                    <Button asChild variant="outline">
                        <a href={result.recordUrl} target="_blank" rel="noreferrer">
                            Open record <ExternalLink className="size-3.5 ml-1" />
                        </a>
                    </Button>
                )}
                {onRestart && (
                    <Button variant="ghost" onClick={onRestart}>
                        <RotateCcw className="size-4 mr-1" /> Start over
                    </Button>
                )}
            </div>
        </div>
    )
}
