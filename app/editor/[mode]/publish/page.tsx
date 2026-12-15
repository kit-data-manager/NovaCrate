import { makeStaticMetadata } from "@/lib/makeStaticMetadata"
import { PublishPage } from "@/components/publish/publish-page"
import { Metadata } from "next"

export const metadata: Metadata = makeStaticMetadata("Publish")

export default function Publish() {
    return <PublishPage />
}
