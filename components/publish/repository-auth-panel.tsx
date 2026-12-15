"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { RepositoryDescriptor, AuthSession } from "@/lib/publishing/types"
import { ExternalLink, Loader2, LogOut, ShieldAlert } from "lucide-react"

/**
 * Step 2 — authentication (plan §5.4). PAT entry for now; OAuth surfaces once a
 * deployment configures it. Tokens are only ever handed to the auth store.
 */
export function RepositoryAuthPanel({
    descriptor,
    session,
    onConnect,
    onDisconnect,
    onBack
}: {
    descriptor: RepositoryDescriptor
    session: AuthSession | undefined
    onConnect: (token: string) => Promise<void>
    onDisconnect: () => Promise<void>
    onBack: () => void
}) {
    const [token, setToken] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const supportsPat = descriptor.capabilities.authMethods.includes("personal-access-token")

    async function connect() {
        if (token.trim().length < 4) {
            setError("The token must be at least 4 characters long")
            return
        }
        setError(null)
        setBusy(true)
        try {
            await onConnect(token.trim())
        } catch {
            // The service transitions to the error step; the error panel explains.
        } finally {
            setBusy(false)
        }
    }

    if (session?.account) {
        return (
            <div className="space-y-4">
                <div>
                    <h2 className="text-lg font-semibold">Connected to {descriptor.name}</h2>
                    <p className="text-sm text-muted-foreground">
                        Connected as <span className="text-foreground">{session.account.displayName}</span>
                        {session.account.email ? ` (${session.account.email})` : ""}.
                    </p>
                </div>
                <div className="flex gap-2">
                    <Button variant="outline" onClick={() => void onDisconnect()}>
                        <LogOut className="size-4 mr-1" /> Disconnect
                    </Button>
                    <Button variant="ghost" onClick={onBack}>
                        Back
                    </Button>
                </div>
            </div>
        )
    }

    return (
        <div className="space-y-4 max-w-xl">
            <div>
                <h2 className="text-lg font-semibold">Connect to {descriptor.name}</h2>
                <p className="text-sm text-muted-foreground">
                    Publishing needs access to a {descriptor.name} account. Your token is stored
                    only in this browser session and never leaves the device except to the{" "}
                    {descriptor.name} API.
                </p>
            </div>

            {!supportsPat && (
                <Alert variant="destructive">
                    <ShieldAlert />
                    <AlertTitle>No login method available</AlertTitle>
                    <AlertDescription>
                        This repository does not support personal access tokens in this deployment.
                    </AlertDescription>
                </Alert>
            )}

            {supportsPat && (
                <div className="space-y-3">
                    <Label htmlFor="publish-pat">Personal access token</Label>
                    <Input
                        id="publish-pat"
                        type="password"
                        autoComplete="off"
                        placeholder="Paste your access token"
                        value={token}
                        onChange={(event) => setToken(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter") void connect()
                        }}
                    />
                    {error && <p className="text-sm text-destructive">{error}</p>}

                    <div className="flex gap-2 items-center">
                        <Button onClick={() => void connect()} disabled={busy}>
                            {busy && <Loader2 className="size-4 mr-1 animate-spin" />}
                            Connect
                        </Button>
                        <Button variant="ghost" onClick={onBack}>
                            Back
                        </Button>
                    </div>

                    {descriptor.documentationUrl && (
                        <a
                            href={descriptor.documentationUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                        >
                            Where do I get a token? <ExternalLink className="size-3" />
                        </a>
                    )}
                </div>
            )}
        </div>
    )
}
