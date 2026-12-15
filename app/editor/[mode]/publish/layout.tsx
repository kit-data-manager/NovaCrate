import { PropsWithChildren } from "react"
import { PublishingProvider } from "@/components/providers/publishing-provider"

export default function Layout({ children }: PropsWithChildren) {
    return <PublishingProvider>{children}</PublishingProvider>
}
