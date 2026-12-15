"use client"

import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { PublishSessionRecord } from "@/lib/publishing/types"
import { History, RotateCcw } from "lucide-react"

/**
 * Offers to resume a per-crate publish session after a reload (plan §8.3,
 * acceptance: "A reload during the draft phase offers to resume the draft").
 * The record contains no tokens; reconnecting is done through the normal auth
 * flow when the session is restored.
 */
export function PublishResumeBanner({
    record,
    onResume,
    onReset
}: {
    record: PublishSessionRecord
    onResume: () => Promise<void> | void
    onReset: () => void
}) {
    const hasDraft = Boolean(record.draftId)
    const publishedDoi = record.publishedResult?.doi

    return (
        <Alert className="border-primary/40 bg-primary/5">
            <History />
            <AlertTitle>Continuing a previous publish session</AlertTitle>
            <AlertDescription className="flex flex-col sm:flex-row sm:items-center gap-2">
                <span className="grow">
                    {publishedDoi && !record.doiWriteBackPending && record.step === "complete"
                        ? `This crate was published earlier (DOI ${publishedDoi}).`
                        : hasDraft
                          ? `A draft (${record.draftId}) for this crate was being prepared.`
                          : "You were preparing to publish this crate."}{" "}
                    You can pick up where you left off.
                </span>
                <div className="flex gap-2 shrink-0">
                    <Button size="sm" onClick={() => void onResume()}>
                        Resume
                    </Button>
                    <Button size="sm" variant="ghost" onClick={onReset}>
                        <RotateCcw className="size-3.5 mr-1" /> Start fresh
                    </Button>
                </div>
            </AlertDescription>
        </Alert>
    )
}
