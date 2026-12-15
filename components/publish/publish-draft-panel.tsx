"use client"

import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { RepositoryDescriptor, PublicationDraft } from "@/lib/publishing/types"
import { ArrowLeft, ExternalLink, Rocket, Trash2 } from "lucide-react"

/**
 * Step 5a — draft (plan §5.8). Shows the created draft, offers to open it on
 * the repository, edit metadata, discard it, or publish it. Publishing from
 * here is the second, explicit confirmation.
 */
export function PublishDraftPanel({
    descriptor,
    draft,
    onPublish,
    onDiscard,
    onEditMetadata,
    busy
}: {
    descriptor: RepositoryDescriptor
    draft: PublicationDraft
    onPublish: () => void
    onDiscard: () => void
    onEditMetadata: () => void
    busy?: boolean
}) {
    const [confirmDiscard, setConfirmDiscard] = useState(false)
    const discardTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

    function requestDiscard() {
        if (!confirmDiscard) {
            setConfirmDiscard(true)
            if (discardTimer.current) clearTimeout(discardTimer.current)
            discardTimer.current = setTimeout(() => setConfirmDiscard(false), 3000)
            return
        }
        onDiscard()
    }

    return (
        <div className="space-y-6">
            <div>
                <h2 className="text-lg font-semibold">Draft created</h2>
                <p className="text-sm text-muted-foreground">
                    A private draft was created on {descriptor.name}. Nothing is public yet — review
                    the draft, then publish it explicitly.
                </p>
            </div>

            <div className="border rounded-lg p-4 space-y-3 max-w-xl">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="font-medium">Draft {draft.id}</span>
                            <Badge variant="secondary">{draft.state}</Badge>
                        </div>
                        {draft.reservedDoi && (
                            <p className="text-sm text-muted-foreground mt-1">
                                Reserved DOI: {draft.reservedDoi}
                            </p>
                        )}
                    </div>
                    {draft.url && (
                        <Button variant="outline" size="sm" asChild>
                            <a href={draft.url} target="_blank" rel="noreferrer">
                                Open draft on {descriptor.name} <ExternalLink className="size-3.5 ml-1" />
                            </a>
                        </Button>
                    )}
                </div>

                <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
                    <li>Metadata saved to the draft.</li>
                    <li>
                        Files are uploaded when you publish (the crate archive is generated
                        at that point).
                    </li>
                    {draft.reservedDoi && <li>DOI reserved by the repository.</li>}
                </ul>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <Button onClick={onPublish} disabled={busy}>
                    <Rocket className="size-4 mr-1" /> Publish draft
                </Button>
                <Button variant="outline" onClick={onEditMetadata} disabled={busy}>
                    <ArrowLeft className="size-4 mr-1" /> Edit metadata
                </Button>
                <Button
                    variant="ghost"
                    onClick={requestDiscard}
                    disabled={busy}
                    className={confirmDiscard ? "text-destructive hover:text-destructive" : ""}
                >
                    <Trash2 className="size-4 mr-1" />
                    {confirmDiscard ? "Click again to discard" : "Discard draft"}
                </Button>
            </div>
        </div>
    )
}
