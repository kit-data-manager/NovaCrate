"use client"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { usePublishingAuthStore } from "@/lib/state/publishing-auth-state"
import { RepositoryDescriptor } from "@/lib/publishing/types"
import { ArrowRight, ExternalLink, Globe, KeyRound } from "lucide-react"

/**
 * Step 1 — repository selection (plan §5.3). Driven entirely by the registry's
 * descriptors; no repository-specific JSX lives here.
 */
export function RepositoryPicker({
    repositories,
    onSelect
}: {
    repositories: RepositoryDescriptor[]
    onSelect: (repositoryId: string) => Promise<void> | void
}) {
    const sessions = usePublishingAuthStore((store) => store.sessions)

    return (
        <div>
            <div className="mb-4">
                <h2 className="text-lg font-semibold">Select a repository</h2>
                <p className="text-sm text-muted-foreground">
                    Your crate will be published to the repository you choose. Publishing a record
                    is public and permanent — you can review everything before it happens.
                </p>
            </div>

            <div className="space-y-3">
                {repositories.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                        No repositories are configured for this instance.
                    </p>
                )}

                {repositories.map((repository) => {
                    const session = sessions[repository.id]

                    return (
                        <div
                            key={repository.id}
                            className="border rounded-lg p-4 flex flex-col gap-3"
                        >
                            <div className="flex items-start justify-between gap-4">
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                        <Globe className="size-4 text-muted-foreground shrink-0" />
                                        <h3 className="font-medium">{repository.name}</h3>
                                    </div>
                                    <p className="text-sm text-muted-foreground mt-1">
                                        {repository.description}
                                    </p>
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => onSelect(repository.id)}
                                >
                                    Select
                                    <ArrowRight className="size-3.5 ml-1" />
                                </Button>
                            </div>

                            <div className="flex items-center flex-wrap gap-1.5">
                                {repository.capabilities.drafting && <Badge>Draft</Badge>}
                                {repository.capabilities.sandbox && <Badge variant="secondary">Sandbox</Badge>}
                                {repository.capabilities.communitySelection && (
                                    <Badge variant="secondary">Communities</Badge>
                                )}
                                {repository.capabilities.authMethods.includes(
                                    "personal-access-token"
                                ) && (
                                    <Badge variant="outline">
                                        <KeyRound /> PAT
                                    </Badge>
                                )}
                            </div>

                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                {session?.account ? (
                                    <span className="text-success">
                                        Connected as {session.account.displayName}
                                    </span>
                                ) : (
                                    <span>Not connected</span>
                                )}
                                {repository.websiteUrl && (
                                    <a
                                        href={repository.websiteUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 hover:text-foreground"
                                    >
                                        Repository website <ExternalLink className="size-3" />
                                    </a>
                                )}
                            </div>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
