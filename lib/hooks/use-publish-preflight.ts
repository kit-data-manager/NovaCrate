import { useCallback, useEffect, useMemo, useState } from "react"
import { useStore } from "zustand"
import { useShallow } from "zustand/react/shallow"
import { useCore } from "@/components/providers/core-provider"
import { useEditorState } from "@/lib/state/editor-state"
import { useValidation, useValidationStore } from "@/lib/validation/hooks"
import { ValidationResult, ValidationResultSeverity } from "@/lib/validation/validation-result"
import { getRootEntityID, isDataEntity } from "@/lib/utils"
import { normalizeVersion } from "@/lib/publishing/doi"
import { IProfileHandler } from "@/lib/core/profiles/IProfileHandler"

/**
 * Editor-state summary plus the live crate validation, computed in the React
 * layer per architecture plan §8.4. The publishing service keeps its own
 * snapshot-based preflight (`getPreflight()`); this hook mirrors what the user
 * sees in the editor so the preflight panel stays reactive to edits.
 */
export interface PublishPreflightSummary {
    total: number
    dataEntities: number
    contextual: number
    root: IEntity | undefined
    /** Normalized version to send, prefilling `"1"` when missing. */
    version: string
    /** True when `root.version` exists but is empty, multi-valued or non-string. */
    versionInvalid: boolean
    hasUnsavedChanges: boolean
    fileCount: number
    totalSize: number
    hasDoi: boolean
}

export interface UsePublishPreflightResult {
    summary: PublishPreflightSummary
    specification: string | undefined
    profiles: IProfileHandler[]
    results: ValidationResult[]
    errorCount: number
    warningCount: number
    ranAtLeastOnce: boolean
    /** Human-readable reasons publishing is blocked. Empty when ready. */
    blockers: string[]
    refreshValidation: () => Promise<void>
}

export function usePublishPreflight(): UsePublishPreflightResult {
    const core = useCore()
    const validation = useValidation()
    const validationStore = useValidationStore()

    const entities = useEditorState((store) => store.entities)
    const specification = useEditorState((store) => store.crateContext.specification)
    const hasUnsavedChanges = useEditorState((store) => store.getHasUnsavedChanges())

    const [profiles, setProfiles] = useState<IProfileHandler[]>(
        () => core.getProfileService().getProfileHandlers()
    )

    useEffect(() => {
        setProfiles(core.getProfileService().getProfileHandlers())
        const remove = core
            .getProfileService()
            .events.addEventListener("profiles-changed", setProfiles)
        return remove
    }, [core])

    const ranAtLeastOnce = useStore(validationStore, (store) => store.ranAtLeastOnce)
    const results = useStore(
        validationStore,
        useShallow((store) =>
            [...store.results].sort((a, b) => b.resultSeverity - a.resultSeverity)
        )
    )

    const summary = useMemo<PublishPreflightSummary>(() => {
        const entityList = Array.from(entities.values())
        const rootId = getRootEntityID(entities)
        const root = rootId ? entities.get(rootId) : undefined
        const dataEntities = entityList.filter(isDataEntity)
        const metadataEntity = entities.get("ro-crate-metadata.json") ? 1 : 0
        const contextual = entityList.length - dataEntities.length - (root ? 1 : 0) - metadataEntity

        const versionValue = root?.version
        const normalized = normalizeVersion(versionValue)
        const fileEntities = dataEntities.filter((entity) => {
            const size = entity.contentSize
            return typeof size === "string" && Number.isFinite(Number(size.trim()))
        })
        const totalSize = fileEntities.reduce((sum, entity) => {
            const size = Number(String(entity.contentSize).trim())
            return size > 0 ? sum + size : sum
        }, 0)

        return {
            total: entityList.length,
            dataEntities: dataEntities.length,
            contextual: Math.max(contextual, 0),
            root,
            version: normalized ?? "1",
            versionInvalid: versionValue !== undefined && normalized === null,
            hasUnsavedChanges,
            fileCount: fileEntities.length,
            totalSize,
            hasDoi: hasRootDoi(root)
        }
    }, [entities, hasUnsavedChanges])

    const errorCount = useMemo(
        () => results.filter((result) => result.resultSeverity === ValidationResultSeverity.error).length,
        [results]
    )
    const warningCount = useMemo(
        () =>
            results.filter(
                (result) =>
                    result.resultSeverity === ValidationResultSeverity.warning ||
                    result.resultSeverity === ValidationResultSeverity.softWarning
            ).length,
        [results]
    )

    const blockers = useMemo(() => {
        const list: string[] = []
        if (!summary.root) list.push("The crate does not have a root entity")
        if (summary.versionInvalid) list.push("The crate version must be a single string value")
        if (errorCount > 0) {
            list.push(errorCount === 1 ? "1 validation error blocks publishing" : `${errorCount} validation errors block publishing`)
        }
        return list
    }, [errorCount, summary.root, summary.versionInvalid])

    const refreshValidation = useCallback(async () => {
        await validation.validateCrate()
    }, [validation])

    return {
        summary,
        specification,
        profiles,
        results,
        errorCount,
        warningCount,
        ranAtLeastOnce,
        blockers,
        refreshValidation
    }
}

function hasRootDoi(root: IEntity | undefined): boolean {
    if (!root) return false
    const values = root.identifier
    if (values === undefined) return false
    const items = Array.isArray(values) ? values : [values]
    return items.some(
        (value) =>
            typeof value === "string" &&
            /^10\.\d+\/\S+$/i.test(value.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:/i, ""))
    )
}
