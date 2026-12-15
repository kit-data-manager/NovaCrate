"use client"

import { Progress } from "@/components/ui/progress"
import { PublishProgress as PublishProgressState } from "@/lib/publishing/types"
import { Loader2, UploadCloud, Rocket } from "lucide-react"

const PHASE_LABELS: Record<PublishProgressState["phase"], string> = {
    upload: "Uploading crate archive",
    publish: "Publishing record",
    processing: "Processing on the repository"
}

/**
 * Upload/publish progress (plan §5.10). Rendered during the async phases of the
 * state machine.
 */
export function PublishProgress({
    progress,
    stepLabel
}: {
    progress: PublishProgressState | undefined
    stepLabel: string
}) {
    const phase = progress?.phase ?? "upload"
    const fraction = progress?.fraction ?? 0
    const Icon = phase === "upload" ? UploadCloud : Rocket

    return (
        <div className="max-w-md mx-auto py-10 space-y-4">
            <div className="flex flex-col items-center gap-3 text-center">
                <div className="size-10 rounded-full bg-primary/10 flex items-center justify-center">
                    <Icon className="size-5" />
                </div>
                <div>
                    <div className="font-medium">{PHASE_LABELS[phase]}</div>
                    <div className="text-sm text-muted-foreground flex items-center gap-2 justify-center">
                        <Loader2 className="size-3.5 animate-spin" /> {stepLabel}
                    </div>
                </div>
            </div>
            <Progress value={phase === "upload" ? fraction * 100 : undefined} />
            {phase === "upload" && progress && progress.total > 0 && (
                <p className="text-xs text-muted-foreground text-center">
                    {(progress.transferred / 1024 / 1024).toFixed(1)} MB of{" "}
                    {(progress.total / 1024 / 1024).toFixed(1)} MB
                </p>
            )}
        </div>
    )
}
