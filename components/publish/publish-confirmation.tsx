"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { PublishPreflightSummary } from "@/lib/hooks/use-publish-preflight"
import { RepositoryDescriptor, RepositoryMetadataValues } from "@/lib/publishing/types"
import { ArrowLeft, ArrowRight, FileUp, Info, ShieldCheck } from "lucide-react"

/**
 * Step 5 — confirmation (plan §5.7). Requires an explicit acknowledgement that
 * the record becomes public and permanent before a draft (or publish) can be
 * created.
 */
export function PublishConfirmation({
    descriptor,
    values,
    summary,
    onCreate,
    onBack,
    busy
}: {
    descriptor: RepositoryDescriptor
    values: RepositoryMetadataValues
    summary: PublishPreflightSummary
    onCreate: () => void
    onBack: () => void
    busy?: boolean
}) {
    const [acknowledged, setAcknowledged] = useState(false)
    const environment = descriptor.capabilities.sandbox ? "Sandbox (test)" : "Production"

    return (
        <div className="space-y-6">
            <div>
                <h2 className="text-lg font-semibold">Confirm publication</h2>
                <p className="text-sm text-muted-foreground">
                    Please review the final details before creating the record.
                </p>
            </div>

            <div className="border rounded-lg divide-y">
                <Row label="Repository">
                    {descriptor.name} — {environment}
                </Row>
                <Row label="Title">{stringValue(values.title)}</Row>
                <Row label="Creators">
                    {Array.isArray(values.creators)
                        ? values.creators
                              .map((creator) =>
                                  typeof creator === "string"
                                      ? creator
                                      : String(creator && "name" in creator ? creator.name : "")
                              )
                              .filter(Boolean)
                              .join(", ")
                        : ""}
                </Row>
                <Row label="License">{stringValue(values.license) ?? "Not specified"}</Row>
                <Row label="Version">{stringValue(values.version) ?? "1"}</Row>
                <Row label="Files">
                    {summary.fileCount} files ({formatSize(summary.totalSize)})
                </Row>
            </div>

            <Alert>
                <ShieldCheck />
                <AlertTitle>Public and permanent</AlertTitle>
                <AlertDescription>
                    Publishing creates a record that is publicly available on {descriptor.name}. Downloaded
                    files and the assigned DOI become permanently associated with this record and cannot be
                    deleted.
                </AlertDescription>
            </Alert>

            <label className="flex items-start gap-2 text-sm cursor-pointer">
                <Checkbox
                    checked={acknowledged}
                    onCheckedChange={(checked) => setAcknowledged(checked === true)}
                />
                <span>
                    I understand that this record will be publicly available and cannot be deleted.
                </span>
            </label>

            <div className="flex justify-between gap-2">
                <Button variant="ghost" onClick={onBack} disabled={busy}>
                    <ArrowLeft className="size-4 mr-1" /> Back
                </Button>
                <Button onClick={onCreate} disabled={!acknowledged || busy}>
                    {descriptor.capabilities.drafting ? (
                        <>
                            Create draft <ArrowRight className="size-4 ml-1" />
                        </>
                    ) : (
                        <>
                            Publish now <FileUp className="size-4 ml-1" />
                        </>
                    )}
                </Button>
            </div>

            {!acknowledged && !busy && (
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                    <Info className="size-3" /> Acknowledge the statement above to continue.
                </p>
            )}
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

function stringValue(value: unknown): string | undefined {
    if (typeof value === "string") return value
    if (Array.isArray(value)) {
        const strings = value.filter((entry): entry is string => typeof entry === "string")
        return strings[0]
    }
    return undefined
}

function formatSize(bytes: number): string {
    if (bytes === 0) return "0 B"
    const units = ["B", "KB", "MB", "GB"]
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
    return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`
}
