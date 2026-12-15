"use client"

import { useMemo } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
    MetadataMappingResult,
    MetadataFieldDescriptor,
    RepositoryMetadataIssue,
    RepositoryMetadataValues
} from "@/lib/publishing/types"
import { ArrowLeft, ArrowRight, Plus, Trash2, TriangleAlert } from "lucide-react"

/**
 * Step 4 — metadata review (plan §5.6). The form is rendered from the
 * adapter's schema; fields map to `RepositoryMetadataValues` by key. Each
 * field shows where its value came from and whether it is required.
 */
export function PublishMetadataForm({
    mapping,
    values,
    onChange,
    validate,
    onContinue,
    onBack,
    busy
}: {
    mapping: MetadataMappingResult
    values: RepositoryMetadataValues
    onChange: (values: RepositoryMetadataValues) => void
    validate: (values: RepositoryMetadataValues) => RepositoryMetadataIssue[]
    onContinue: () => void
    onBack: () => void
    busy?: boolean
}) {
    const issues = useMemo(() => validate(values), [values, validate])
    const blockers = issues.filter((issue) => issue.severity === "error")

    function setValue(key: string, value: unknown) {
        onChange({ ...values, [key]: value })
    }

    return (
        <div className="space-y-6">
            <div>
                <h2 className="text-lg font-semibold">Review repository metadata</h2>
                <p className="text-sm text-muted-foreground">
                    NovaCrate extracted these values from your crate. Correct anything before
                    continuing — nothing is sent to the repository yet.
                </p>
            </div>

            {blockers.length > 0 && (
                <Alert variant="destructive">
                    <TriangleAlert />
                    <AlertTitle>Missing required metadata</AlertTitle>
                    <AlertDescription>
                        <ul className="list-disc pl-4 space-y-1">
                            {blockers.map((issue) => (
                                <li key={issue.field}>
                                    {issue.field}: {issue.message}
                                </li>
                            ))}
                        </ul>
                    </AlertDescription>
                </Alert>
            )}

            <div className="space-y-5">
                {mapping.schema.fields.map((field) => {
                    const mapped = mapping.values[field.key]
                    return (
                        <div key={field.key} className="space-y-1.5">
                            <div className="flex items-center gap-2">
                                <Label htmlFor={`publish-field-${field.key}`}>
                                    {field.label}
                                    {field.required && <span className="text-destructive"> *</span>}
                                </Label>
                                {mapped && (
                                    <span className="text-xs text-muted-foreground">
                                        · {sourceLabel(mapped.source)} · {confidenceLabel(mapped.confidence)}
                                    </span>
                                )}
                            </div>
                            <FieldEditor
                                field={field}
                                value={values[field.key]}
                                setValue={(value) => setValue(field.key, value)}
                            />
                            {mapped?.crateLocations && mapped.crateLocations.length > 0 && (
                                <p className="text-xs text-muted-foreground">
                                    From{" "}
                                    {mapped.crateLocations
                                        .map(
                                            (location) =>
                                                `${location.entityId} → ${location.propertyName}`
                                        )
                                        .join(", ")}
                                </p>
                            )}
                            {issues
                                .filter((issue) => issue.field === field.key)
                                .map((issue) => (
                                    <p
                                        key={issue.field}
                                        className="text-xs text-destructive"
                                    >
                                        {issue.message}
                                    </p>
                                ))}
                        </div>
                    )
                })}
            </div>

            <div className="flex justify-between gap-2">
                <Button variant="ghost" onClick={onBack} disabled={busy}>
                    <ArrowLeft className="size-4 mr-1" /> Back
                </Button>
                <Button onClick={onContinue} disabled={blockers.length > 0 || busy}>
                    Continue <ArrowRight className="size-4 ml-1" />
                </Button>
            </div>
        </div>
    )
}

function FieldEditor({
    field,
    value,
    setValue
}: {
    field: MetadataFieldDescriptor
    value: unknown
    setValue: (value: unknown) => void
}) {
    switch (field.type) {
        case "textarea":
            return (
                <Textarea
                    id={`publish-field-${field.key}`}
                    value={stringValue(value)}
                    onChange={(event) => setValue(event.target.value)}
                    rows={4}
                />
            )
        case "select":
            return (
                <Select value={stringValue(value) ?? ""} onValueChange={(next) => setValue(next)}>
                    <SelectTrigger id={`publish-field-${field.key}`}>
                        <SelectValue placeholder="Select…" />
                    </SelectTrigger>
                    <SelectContent>
                        {(field.options ?? []).map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                                {option.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            )
        case "creators":
            return (
                <CreatorsEditor value={value} onChange={setValue} fieldId={field.key} />
            )
        case "keywords":
            return (
                <Input
                    id={`publish-field-${field.key}`}
                    value={(value as string[] | undefined)?.join(", ") ?? ""}
                    onChange={(event) =>
                        setValue(
                            event.target.value
                                .split(",")
                                .map((entry) => entry.trim())
                                .filter((entry) => entry.length > 0)
                        )
                    }
                    placeholder="Comma-separated keywords"
                />
            )
        default:
            return (
                <Input
                    id={`publish-field-${field.key}`}
                    value={stringValue(value) ?? ""}
                    onChange={(event) => setValue(event.target.value)}
                    placeholder={field.description}
                />
            )
    }
}

function CreatorsEditor({
    value,
    onChange,
    fieldId
}: {
    value: unknown
    onChange: (value: unknown) => void
    fieldId: string
}) {
    const creators: CreatorRow[] = Array.isArray(value)
        ? value.map((entry) =>
              typeof entry === "string"
                  ? { name: entry }
                  : {
                        name: entry && typeof entry === "object" ? String(entry.name ?? "") : "",
                        orcid:
                            entry && typeof entry === "object" && "orcid" in entry
                                ? String(entry.orcid ?? "")
                                : undefined,
                        affiliation:
                            entry && typeof entry === "object" && "affiliation" in entry
                                ? String(entry.affiliation ?? "")
                                : undefined
                    }
          )
        : []

    function update(index: number, patch: Partial<CreatorRow>) {
        const next = creators.map((creator, i) => (i === index ? { ...creator, ...patch } : creator))
        onChange(next)
    }

    function add() {
        onChange([...creators, { name: "" }])
    }

    function remove(index: number) {
        onChange(creators.filter((_, i) => i !== index))
    }

    return (
        <div className="space-y-2">
            {creators.length === 0 && (
                <p className="text-sm text-muted-foreground">No creators mapped.</p>
            )}
            {creators.map((creator, index) => (
                <div key={index} className="flex gap-2 items-start">
                    <Input
                        aria-label={`${fieldId} creator name`}
                        value={creator.name}
                        placeholder="Name"
                        onChange={(event) => update(index, { name: event.target.value })}
                        className="min-w-0 grow"
                    />
                    <Input
                        aria-label={`${fieldId} creator ORCID`}
                        value={creator.orcid ?? ""}
                        placeholder="ORCID iD"
                        onChange={(event) => update(index, { orcid: event.target.value })}
                        className="w-40"
                    />
                    <Input
                        aria-label={`${fieldId} creator affiliation`}
                        value={creator.affiliation ?? ""}
                        placeholder="Affiliation"
                        onChange={(event) => update(index, { affiliation: event.target.value })}
                        className="w-48"
                    />
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => remove(index)}
                        aria-label="Remove creator"
                    >
                        <Trash2 className="size-4" />
                    </Button>
                </div>
            ))}
            <Button variant="outline" size="sm" onClick={add}>
                <Plus className="size-3.5 mr-1" /> Add creator
            </Button>
        </div>
    )
}

interface CreatorRow {
    name: string
    orcid?: string
    affiliation?: string
}

function stringValue(value: unknown): string | undefined {
    if (typeof value === "string") return value
    if (Array.isArray(value)) {
        const strings = value.filter((entry): entry is string => typeof entry === "string")
        return strings[0]
    }
    if (value === null || value === undefined) return undefined
    return String(value)
}

function sourceLabel(source: string): string {
    switch (source) {
        case "crate":
            return "from crate"
        case "default":
            return "default"
        case "user":
            return "edited"
        default:
            return source
    }
}

function confidenceLabel(confidence: string): string {
    switch (confidence) {
        case "exact":
            return "exact match"
        case "derived":
            return "derived"
        case "missing":
            return "missing"
        default:
            return confidence
    }
}
