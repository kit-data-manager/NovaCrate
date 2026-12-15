import { cn } from "@/lib/utils"
import { Check } from "lucide-react"

const STEPS = ["Repository", "Login", "Review", "Publish"] as const

function stageIndex(stage: PublishStage): number {
    return STEPS.indexOf(stage as (typeof STEPS)[number])
}

export type PublishStage = "Repository" | "Login" | "Review" | "Publish"

/**
 * Top-of-page step indicator (plan §5.2). The stage is derived by the page
 * from the publishing service state; this component only renders.
 */
export function PublishStepper({ stage }: { stage: PublishStage }) {
    const current = stageIndex(stage)

    return (
        <div className="flex items-center gap-2 flex-wrap">
            {STEPS.map((label, index) => {
                const done = index < current
                const active = index === current
                return (
                    <div className="flex items-center gap-2" key={label}>
                        {index > 0 && <div className="w-6 h-px bg-border" />}
                        <div
                            className={cn(
                                "flex items-center gap-2 rounded-full px-3 py-1 text-sm border",
                                active &&
                                    "border-primary bg-primary/10 text-foreground font-medium",
                                done && "border-transparent text-muted-foreground",
                                !active && !done && "border-border text-muted-foreground"
                            )}
                        >
                            {done ? (
                                <Check className="size-3.5" />
                            ) : (
                                <span className="text-xs text-muted-foreground">{index + 1}</span>
                            )}
                            <span>{label}</span>
                        </div>
                    </div>
                )
            })}
        </div>
    )
}
