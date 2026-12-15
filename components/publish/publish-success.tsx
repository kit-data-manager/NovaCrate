"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { RepositoryDescriptor, PublishResult } from "@/lib/publishing/types"
import { Check, Copy, ExternalLink, PartyPopper } from "lucide-react"

/**
 * Success view (plan §5.11): DOI, record URL, version, repository, and a
 * copyable citation. Requires the publish result; shown after a successful
 * publish or when resuming a completed session.
 */
export function PublishSuccess({
    result,
    descriptor,
    onRestart
}: {
    result: PublishResult
    descriptor: RepositoryDescriptor | undefined
    onRestart: () => void
}) {
    const [copied, setCopied] = useState(false)

    const citation = [
        result.doi ?? "",
        descriptor?.name ?? result.repositoryId,
        `Version ${result.version}`,
        result.publishedAt.slice(0, 10)
    ]
        .filter(Boolean)
        .join(" · ")

    async function copyCitation() {
        await navigator.clipboard.writeText(citation)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
    }

    return (
        <div className="max-w-xl space-y-6">
            <div className="flex flex-col items-center gap-3 text-center">
                <div className="size-12 rounded-full bg-success/10 text-success flex items-center justify-center">
                    <PartyPopper className="size-6" />
                </div>
                <div>
                    <h2 className="text-xl font-semibold">Published!</h2>
                    <p className="text-sm text-muted-foreground">
                        Your record is live on {descriptor?.name ?? "the repository"} and the DOI
                        was written back to the crate root entity.
                    </p>
                </div>
            </div>

            <div className="border rounded-lg divide-y">
                {result.doi && <Row label="DOI">{result.doi}</Row>}
                <Row label="Record ID">{result.recordId}</Row>
                <Row label="Version">{result.version}</Row>
                <Row label="Published">{result.publishedAt.slice(0, 10)}</Row>
            </div>

            <div className="border rounded-lg p-4 space-y-2">
                <div className="text-sm text-muted-foreground">Citation</div>
                <p className="text-sm break-words">{citation}</p>
                <Button variant="outline" size="sm" onClick={() => void copyCitation()}>
                    {copied ? <Check className="size-3.5 mr-1" /> : <Copy className="size-3.5 mr-1" />}
                    {copied ? "Copied" : "Copy citation"}
                </Button>
            </div>

            <div className="flex flex-wrap gap-2">
                {result.recordUrl && (
                    <Button asChild>
                        <a href={result.recordUrl} target="_blank" rel="noreferrer">
                            Open record <ExternalLink className="size-4 ml-1" />
                        </a>
                    </Button>
                )}
                <Button variant="ghost" onClick={onRestart}>
                    Publish another crate
                </Button>
            </div>
        </div>
    )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-start justify-between gap-4 px-4 py-2.5 text-sm">
            <span className="text-muted-foreground shrink-0">{label}</span>
            <span className="text-right min-w-0 break-words">{children}</span>
        </div>
    )
}
