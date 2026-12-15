"use client"

import { useCallback, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { ValidationResultLine } from "@/components/editor/validation/validation-result-line"
import { useLayoutState } from "@/lib/state/layout-state"
import { useCrateMutations } from "@/lib/hooks/use-crate-mutations"
import { editorState } from "@/lib/state/editor-state"
import { useCore } from "@/components/providers/core-provider"
import { UsePublishPreflightResult } from "@/lib/hooks/use-publish-preflight"
import { RefreshCw, Save, TriangleAlert, CheckCircle2, Database, Files, FileWarning } from "lucide-react"

/**
 * Step 3 — preflight (plan §5.5). Inline crate summary + validation. The
 * version edit writes straight through to the core service so the value the
 * user sees is the value that gets persisted and mapped.
 */
export function PublishPreflight({
    preflight,
    onContinue
}: {
    preflight: UsePublishPreflightResult
    onContinue: (version: string) => Promise<void> | void
}) {
    const { summary, specification, profiles, results, blockers, refreshValidation } = preflight
    const [version, setVersion] = useState(summary.version)
    const [savingVersion, setSavingVersion] = useState(false)
    const [savingAll, setSavingAll] = useState(false)
    const [continuing, setContinuing] = useState(false)

    const core = useCore()
    const { saveAllEntities } = useCrateMutations()
    const setShowValidationDrawer = useLayoutState((store) => store.setShowValidationDrawer)

    const saveVersion = useCallback(async () => {
        const root = summary.root
        if (!root) return
        setSavingVersion(true)
        try {
            await core.getMetadataService().updateEntity({ ...root, version: version.trim() || "1" })
        } finally {
            setSavingVersion(false)
        }
    }, [core, summary.root, version])

    const saveAll = useCallback(async () => {
        setSavingAll(true)
        try {
            await saveAllEntities(editorState.getState().getChangedEntities())
        } finally {
            setSavingAll(false)
        }
    }, [saveAllEntities])

    async function continueClicked() {
        await saveVersion()
        setContinuing(true)
        try {
            await onContinue(version.trim() || "1")
        } finally {
            setContinuing(false)
        }
    }

    // Plan §5.5: unsaved metadata changes block until they are saved.
    const blocked = blockers.length > 0 || summary.hasUnsavedChanges

    return (
        <div className="space-y-6">
            <div>
                <h2 className="text-lg font-semibold">Review your crate before publishing</h2>
                <p className="text-sm text-muted-foreground">
                    Everything NovaCrate will send to the repository, based on the current state of
                    your crate.
                </p>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
                {/* Crate summary */}
                <div className="border rounded-lg p-4 space-y-4">
                    <h3 className="font-medium flex items-center gap-2">
                        <Database className="size-4 text-muted-foreground" /> Crate summary
                    </h3>

                    <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="border rounded-md p-2">
                            <div className="text-2xl font-semibold">{summary.total}</div>
                            <div className="text-xs text-muted-foreground">entities</div>
                            <div className="text-xs text-muted-foreground mt-1">
                                {summary.dataEntities} data · {summary.contextual} contextual
                            </div>
                        </div>
                        <div className="border rounded-md p-2">
                            <div className="text-2xl font-semibold">{summary.fileCount}</div>
                            <div className="text-xs text-muted-foreground">files</div>
                            <div className="text-xs text-muted-foreground mt-1">
                                {formatSize(summary.totalSize)}
                            </div>
                        </div>
                        <div className="border rounded-md p-2">
                            <div className="text-2xl font-semibold">
                                {specification ?? <Skeleton className="w-12 h-6 inline-block" />}
                            </div>
                            <div className="text-xs text-muted-foreground">RO-Crate version</div>
                        </div>
                    </div>

                    <div className="space-y-2 text-sm">
                        <div className="flex justify-between gap-4">
                            <span className="text-muted-foreground">Active profiles</span>
                            <span className="text-right">
                                {profiles.length === 0 ? (
                                    "None"
                                ) : (
                                    profiles
                                        .map((profile) =>
                                            profile.getIsReady() ? profile.name : `${profile.name} (loading)`
                                        )
                                        .join(", ")
                                )}
                            </span>
                        </div>
                        <div className="flex justify-between gap-4">
                            <span className="text-muted-foreground">DOI already present</span>
                            <span>{summary.hasDoi ? "Yes" : "No"}</span>
                        </div>
                        <div className="flex justify-between gap-4">
                            <span className="text-muted-foreground">Unsaved changes</span>
                            <span>{summary.hasUnsavedChanges ? "Yes" : "No"}</span>
                        </div>
                    </div>

                    <div className="space-y-1">
                        <div className="flex items-center gap-2">
                            <Label htmlFor="publish-version">Version</Label>
                            {summary.versionInvalid && (
                                <span className="text-xs text-warn flex items-center gap-1">
                                    <TriangleAlert className="size-3" /> must be a single value
                                </span>
                            )}
                        </div>
                        <div className="flex gap-2 max-w-xs">
                            <Input
                                id="publish-version"
                                value={version}
                                onChange={(event) => setVersion(event.target.value)}
                                onBlur={() => void saveVersion()}
                            />
                            <Button
                                variant="outline"
                                size="icon"
                                onClick={() => void saveVersion()}
                                disabled={savingVersion}
                                aria-label="Save version"
                            >
                                <Save className="size-4" />
                            </Button>
                        </div>
                        <p className="text-xs text-muted-foreground">
                            The version is written to the root entity and included in the archive.
                        </p>
                    </div>
                </div>

                {/* Validation */}
                <div className="border rounded-lg p-4 space-y-3">
                    <div className="flex items-center justify-between">
                        <h3 className="font-medium flex items-center gap-2">
                            <FileWarning className="size-4 text-muted-foreground" /> Validation
                        </h3>
                        <div className="flex items-center gap-2">
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => void refreshValidation()}
                            >
                                <RefreshCw className="size-3.5 mr-1" /> Refresh
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setShowValidationDrawer(true)}
                            >
                                Open validation drawer
                            </Button>
                        </div>
                    </div>

                    {!preflight.ranAtLeastOnce ? (
                        <p className="text-sm text-muted-foreground">
                            Run validation to see issues before publishing.
                        </p>
                    ) : results.length === 0 ? (
                        <div className="flex items-center gap-2 text-sm text-success">
                            <CheckCircle2 className="size-4" /> No issues found
                        </div>
                    ) : (
                        <div className="space-y-1 max-h-64 overflow-y-auto">
                            {preflight.errorCount > 0 && (
                                <Alert variant="destructive" className="mb-2">
                                    <TriangleAlert />
                                    <AlertTitle>
                                        {preflight.errorCount} error
                                        {preflight.errorCount === 1 ? "" : "s"}
                                    </AlertTitle>
                                    <AlertDescription>
                                        Validation errors block publishing.
                                    </AlertDescription>
                                </Alert>
                            )}
                            {results.slice(0, 20).map((result) => (
                                <ValidationResultLine key={result.id} result={result} truncate />
                            ))}
                            {results.length > 20 && (
                                <p className="text-xs text-muted-foreground px-2">
                                    … and {results.length - 20} more. Open the validation drawer for
                                    the full list.
                                </p>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {blocked && (
                <Alert variant="destructive">
                    <TriangleAlert />
                    <AlertTitle>Publishing is blocked</AlertTitle>
                    <AlertDescription>
                        <ul className="list-disc pl-4 space-y-1">
                            {summary.hasUnsavedChanges && (
                                <li>
                                    You have unsaved changes.{" "}
                                    <Button
                                        variant="link"
                                        size="sm"
                                        className="p-0 h-auto"
                                        onClick={() => void saveAll()}
                                        disabled={savingAll}
                                    >
                                        Save changes
                                    </Button>{" "}
                                    to continue.
                                </li>
                            )}
                            {blockers.map((blocker) => (
                                <li key={blocker}>{blocker}</li>
                            ))}
                        </ul>
                    </AlertDescription>
                </Alert>
            )}

            <div className="flex justify-end gap-2">
                <Button onClick={() => void continueClicked()} disabled={blocked || continuing}>
                    {continuing ? "Preparing…" : "Continue to metadata review"}
                </Button>
            </div>
        </div>
    )
}

function formatSize(bytes: number): string {
    if (bytes === 0) return "0 B"
    const units = ["B", "KB", "MB", "GB"]
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
    return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`
}
