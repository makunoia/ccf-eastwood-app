import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { IconArrowLeft } from "@tabler/icons-react"
import { auth } from "@/lib/auth"
import { isSuperAdmin } from "@/lib/permissions"
import { PageActions, PageHeader } from "@/components/page-header"
import { getDuplicateDGroups } from "./actions"
import { DuplicateDGroupsClient } from "./duplicates-client"

export const metadata: Metadata = { title: "Duplicate DGroups" }

export default async function DuplicateDGroupsPage({ searchParams }: {
  searchParams: Promise<{ name?: string }>
}) {
  if (!isSuperAdmin(await auth())) redirect("/small-groups")
  const [{ name }, result] = await Promise.all([searchParams, getDuplicateDGroups()])
  return (
    <div className="flex flex-1 flex-col gap-6 p-6">
      <PageHeader
        title="Duplicate DGroups"
        actions={<PageActions actions={[{ label: "Back to DGroups", href: "/small-groups", icon: <IconArrowLeft /> }]} />}
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        Review records with the same name, ignoring capitalization and extra spaces. Names alone do not prove a duplicate.
        Compare leaders and schedules before merging, or open a record to rename a genuinely different group.
      </p>
      {result.success
        ? <DuplicateDGroupsClient key={`${name ?? ""}:${result.data.flatMap((s) => s.groups.map((g) => `${g.id}:${g.updatedAt}`)).join(",")}`} sets={result.data} selectedKey={name} />
        : <p role="alert" className="text-sm text-destructive">{result.error}</p>}
    </div>
  )
}
