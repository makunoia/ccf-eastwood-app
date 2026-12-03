"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import type { ColumnDef } from "@tanstack/react-table"
import { toast } from "sonner"
import { IconArrowLeft, IconGitMerge } from "@tabler/icons-react"
import { DataTable } from "@/components/ui/data-table"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { FilterBar } from "@/components/filter-bar"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import type { DuplicateDGroup, DuplicateDGroupSet, DGroupMergePreview } from "@/lib/small-groups/merge-duplicates"
import { dGroupScheduleLabel } from "@/lib/small-groups/list-filters"
import { dGroupLeaders } from "@/lib/small-groups/leadership"
import { previewDGroupMerge, mergeDGroupDuplicates } from "./actions"

const identifierLink = "font-medium underline decoration-dashed underline-offset-2 decoration-foreground/50 hover:decoration-foreground transition-colors"
const recordLabel = (g: DuplicateDGroup) => `${g.name} (${g.id.slice(-8)})`
const leaderLabel = (g: DuplicateDGroup) => dGroupLeaders(g).map((leader) => `${leader.firstName} ${leader.lastName}`).join(" & ")
const createdLabel = (date: string) => new Date(date).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", year: "numeric", month: "short", day: "numeric" })

const setColumns: ColumnDef<DuplicateDGroupSet>[] = [
  { id: "name", header: "DGroup name", meta: { label: "DGroup name", width: "name", locked: true }, cell: ({ row }) => (
    <Link className={identifierLink} href={`/small-groups/duplicates?name=${encodeURIComponent(row.original.key)}`}>{row.original.groups[0].name}</Link>
  ) },
  { id: "records", header: "Records", meta: { label: "Records", width: "narrow", align: "right" }, cell: ({ row }) => row.original.groups.length },
  { id: "leaders", header: "Leaders", meta: { label: "Leaders", width: "name" }, cell: ({ row }) => [...new Set(row.original.groups.map(leaderLabel))].join(", ") },
  { id: "members", header: "Members", meta: { label: "Members", width: "narrow", align: "right" }, cell: ({ row }) => row.original.groups.reduce((n, g) => n + g._count.members, 0) },
]

const memberColumns: ColumnDef<DGroupMergePreview["members"][number]>[] = [
  { id: "name", header: "Member", meta: { label: "Member", width: "name", locked: true }, cell: ({ row }) => (
    <Link href={`/members/${row.original.id}`} className={identifierLink}>{row.original.firstName} {row.original.lastName}</Link>
  ) },
  { accessorKey: "groupStatus", header: "Standing", meta: { label: "Standing", width: "status" }, cell: ({ row }) => row.original.groupStatus ?? "Not set" },
  { id: "origin", header: "Original record", meta: { label: "Original record", width: "name" }, cell: ({ row }) => `${row.original.groupName} (${row.original.groupId.slice(-8)})` },
]

export function DuplicateDGroupsClient({ sets, selectedKey }: { sets: DuplicateDGroupSet[]; selectedKey?: string }) {
  const [search, setSearch] = useState("")
  const selected = sets.find((set) => set.key === selectedKey)
  if (selected) return <DuplicateSetReview set={selected} />
  const query = search.trim().toLocaleLowerCase()
  const filtered = sets.filter((set) => set.key.includes(query) || set.groups.some((g) => leaderLabel(g).toLocaleLowerCase().includes(query)))
  return (
    <>
      <FilterBar searchValue={search} onSearch={setSearch} searchPlaceholder="Search names or leaders..." activeCount={0} hasActive={Boolean(search)} onClear={() => setSearch("")} />
      <DataTable tableKey="small-groups.duplicates" columns={setColumns} data={filtered} rowLabel={{ one: "duplicate-name set", many: "duplicate-name sets" }} emptyState={(
        <p>{sets.length ? "No duplicate names match your search." : "No duplicate DGroup names found. No records were changed."}</p>
      )} />
    </>
  )
}

function DuplicateSetReview({ set }: { set: DuplicateDGroupSet }) {
  const router = useRouter()
  const [keeperId, setKeeperId] = useState("")
  const [duplicateIds, setDuplicateIds] = useState<string[]>([])
  const [preview, setPreview] = useState<DGroupMergePreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, startTransition] = useTransition()

  function resetPreview() { setPreview(null); setError(null); setConfirmOpen(false) }
  const columns: ColumnDef<DuplicateDGroup>[] = [
    { id: "keep", header: "Retain", meta: { width: "name", locked: true, noTruncate: true }, cell: ({ row }) => (
      <Button variant={keeperId === row.original.id ? "default" : "outline"} size="sm" disabled={busy} aria-pressed={keeperId === row.original.id}
        aria-label={`Keep ${recordLabel(row.original)}`} onClick={() => {
          setKeeperId(row.original.id)
          setDuplicateIds((ids) => ids.filter((id) => id !== row.original.id))
          resetPreview()
        }}>{keeperId === row.original.id ? "Keeping" : "Keep this"}</Button>
    ) },
    { id: "merge", header: "Merge", meta: { width: "status", locked: true }, cell: ({ row }) => (
      <Checkbox aria-label={`Merge ${recordLabel(row.original)}`} disabled={busy || keeperId === row.original.id} checked={duplicateIds.includes(row.original.id)} onCheckedChange={(checked) => {
        setDuplicateIds((ids) => checked === true ? [...ids, row.original.id] : ids.filter((id) => id !== row.original.id))
        resetPreview()
      }} />
    ) },
    { id: "name", header: "Record", meta: { label: "Record", width: "name", locked: true, noTruncate: true }, cell: ({ row }) => (
      <div className="space-y-1"><Link href={`/small-groups/${row.original.id}`} className={identifierLink}>{row.original.name}</Link>
        <p className="break-all text-xs text-muted-foreground">{row.original.id}</p><p className="text-xs text-muted-foreground">Created {createdLabel(row.original.createdAt)}</p></div>
    ) },
    { id: "leader", header: "Leaders", meta: { label: "Leaders", width: "name" }, cell: ({ row }) => leaderLabel(row.original) },
    { id: "members", header: "Size", meta: { label: "Members", width: "narrow", align: "right" }, cell: ({ row }) => row.original._count.members },
    { id: "schedule", header: "Schedule", meta: { label: "Schedule", width: "text" }, cell: ({ row }) => dGroupScheduleLabel(row.original) },
    { id: "settings", header: "Settings", meta: { label: "Settings", width: "wide", noTruncate: true }, cell: ({ row: { original: g } }) => (
      <div className="space-y-1 text-sm">
        <p>{g.groupType} · {g.status} · {g.meetingFormat === "InPerson" ? "In person" : g.meetingFormat ?? "Format not set"}</p>
        <p>{g.locationCity ?? "City not set"} · Limit: {g.memberLimit ?? "None"}</p>
        <p>Parent: {g.parentGroup?.name ?? g.parentSatellite ?? "None"}</p>
        <p>Life stages: {g.lifeStages.map((l) => l.name).join(", ") || "All"}</p>
        <p>Gender: {g.genderFocus ?? "Not set"} · Ages: {g.ageRangeMin ?? "Any"} to {g.ageRangeMax ?? "Any"}</p>
        <p>Languages: {g.language.join(", ") || "Not set"}</p>
        <p className="text-muted-foreground">{g._count.memberRequests} requests · {g._count.logs} history entries · {g._count.childGroups} child groups</p>
      </div>
    ) },
  ]

  function review() {
    startTransition(async () => {
      setError(null)
      try {
        const result = await previewDGroupMerge({ keeperId, duplicateIds })
        if (result.success) setPreview(result.data)
        else { setPreview(null); setError(result.error) }
      } catch { setPreview(null); setError("Could not reach the server. Your records have not been changed.") }
    })
  }

  function merge() {
    if (!preview) return
    startTransition(async () => {
      setError(null)
      try {
        const result = await mergeDGroupDuplicates({ keeperId: preview.keeperId, duplicateIds: preview.duplicateIds, fingerprint: preview.fingerprint })
        setConfirmOpen(false)
        if (!result.success) { setPreview(null); setError(result.error); return }
        toast.success(`Merged ${preview.duplicateIds.length} duplicate DGroup record(s). Memberships and history were preserved.`)
        router.push("/small-groups/duplicates")
        router.refresh()
      } catch {
        setConfirmOpen(false); setPreview(null)
        setError("The server response was interrupted. Refresh the list to check the outcome before trying again.")
      }
    })
  }

  const keeper = preview?.groups.find((g) => g.id === preview.keeperId)
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" asChild><Link href="/small-groups/duplicates"><IconArrowLeft />All duplicate names</Link></Button>
        <p className="text-sm text-muted-foreground">Choose one record to keep and tick the duplicates to merge.</p>
      </div>
      <p className="text-sm text-muted-foreground sm:hidden">Scroll the comparison sideways to see leaders, schedules, and settings.</p>
      <DataTable columns={columns} data={set.groups} rowLabel={{ one: "record", many: "records" }} hidePagination />
      <Button onClick={review} disabled={busy || !keeperId || duplicateIds.length === 0}>
        <IconGitMerge />{busy ? "Working..." : "Preview merge"}
      </Button>
      {error && <p role="alert" className="max-w-prose text-sm text-destructive">{error}</p>}
      {preview && keeper && (
        <section aria-label="Merge preview" className="space-y-4 border-t pt-6">
          <h3 className="type-title">Review before merging</h3>
          <p className="max-w-prose text-sm">
            Keep <strong>{recordLabel(keeper)}</strong>, led by {leaderLabel(keeper)}.
            Move {preview.movingMembers} members into it for a combined roster of {preview.mergedMemberCount}.
            Permanently remove {preview.duplicateIds.length} duplicate record(s).
          </p>
          <p className="max-w-prose text-sm text-muted-foreground">
            The retained record keeps its name, leader, status, meeting settings, capacity, parent, and confirmation link.
            Other settings from removed records are saved in the merge audit, not applied to the retained group.
            Their confirmation links stop working. Guest claims, requests, child groups, linked breakout groups,
            confirmation submissions, and history move to the retained record. Historical submissions are not rewritten.
          </p>
          {preview.warnings.length > 0 && <ul className="max-w-prose list-disc space-y-2 pl-5 text-sm">{preview.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
          {preview.blockers.length > 0 && <div role="alert" className="space-y-2 rounded-md border border-destructive/40 p-4 text-sm"><p className="font-medium">Resolve these before merging</p><ul className="list-disc space-y-2 pl-5">{preview.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul></div>}
          <details>
            <summary className="cursor-pointer text-sm font-medium">Review combined membership ({preview.mergedMemberCount})</summary>
            <div className="mt-3"><DataTable columns={memberColumns} data={preview.members} rowLabel={{ one: "member", many: "members" }} /></div>
          </details>
          <Button variant="destructive" disabled={busy || preview.blockers.length > 0} onClick={() => setConfirmOpen(true)}>Confirm merge...</Button>
        </section>
      )}
      <AlertDialog open={confirmOpen} onOpenChange={(open) => { if (!busy) setConfirmOpen(open) }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Merge these DGroup records?</AlertDialogTitle>
            <AlertDialogDescription>
              Keep {keeper ? recordLabel(keeper) : "the chosen record"} and permanently remove {preview?.duplicateIds.length ?? 0} duplicate record(s).
              Memberships and history are preserved. This cannot be undone from the app.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={(event) => { event.preventDefault(); merge() }}>{busy ? "Merging..." : "Merge DGroups"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
