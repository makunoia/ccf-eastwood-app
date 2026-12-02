"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { IconArrowLeft, IconLoader, IconPlus, IconSearch } from "@tabler/icons-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog"
import { GroupTypeBadge } from "@/components/group-type-badge"
import { dGroupScheduleLabel } from "@/lib/small-groups/list-filters"
import {
  assignMemberToSmallGroup, searchDGroupsForMember, type MemberDGroupOption,
} from "../matching-actions"

export function AddMemberDGroupDialog({ memberId, memberName }: { memberId: string; memberName: string }) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const submitting = React.useRef(false)

  async function confirm(group: MemberDGroupOption) {
    if (submitting.current) return
    submitting.current = true
    setSaving(true)
    try {
      const result = await assignMemberToSmallGroup(memberId, group.id)
      if (!result.success) {
        toast.error(result.error)
        return
      }
      toast.success(`${memberName} added to ${group.name}`)
      setOpen(false)
      router.refresh()
    } catch {
      toast.error("Could not add the member. Please try again.")
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!submitting.current) setOpen(next) }}>
      <DialogTrigger asChild>
        <Button type="button" size="sm">
          <IconPlus className="size-4" aria-hidden="true" />
          Add to a DGroup
        </Button>
      </DialogTrigger>
      {open && (
        <DialogContent className="sm:max-w-xl" showCloseButton={!saving}>
          <DialogHeader>
            <DialogTitle>Add to a DGroup</DialogTitle>
            <DialogDescription>
              Choose a DGroup for {memberName}. Membership is confirmed immediately.
            </DialogDescription>
          </DialogHeader>
          <DGroupSelection
            memberId={memberId}
            memberName={memberName}
            saving={saving}
            onConfirm={confirm}
            onCancel={() => setOpen(false)}
          />
        </DialogContent>
      )}
    </Dialog>
  )
}

function DGroupSelection({ memberId, memberName, saving, onConfirm, onCancel }: {
  memberId: string
  memberName: string
  saving: boolean
  onConfirm: (group: MemberDGroupOption) => Promise<void>
  onCancel: () => void
}) {
  const [query, setQuery] = React.useState("")
  const [result, setResult] = React.useState<Awaited<ReturnType<typeof searchDGroupsForMember>> | null>(null)
  const [selected, setSelected] = React.useState<MemberDGroupOption | null>(null)
  const [retry, setRetry] = React.useState(0)
  const searchId = React.useId()
  const headingRef = React.useRef<HTMLHeadingElement>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const search = query.trim()
  const searching = search.length >= 2 && result === null

  React.useEffect(() => {
    if (search.length < 2) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const response = await searchDGroupsForMember(search)
        if (!cancelled) setResult(response)
      } catch {
        if (!cancelled) setResult({ success: false, error: "Failed to search DGroups. Please try again." })
      }
    }, 250)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [search, retry])

  React.useEffect(() => {
    if (selected) headingRef.current?.focus()
    else inputRef.current?.focus()
  }, [selected])

  const full = selected?.memberLimit != null && selected._count.members >= selected.memberLimit
  const ownGroup = selected?.leaderId === memberId

  return (
    <>
      {selected ? (
        <div className="space-y-4">
          <Button type="button" variant="ghost" size="sm" className="-ml-2" disabled={saving} onClick={() => setSelected(null)}>
            <IconArrowLeft className="size-4" aria-hidden="true" />
            Choose another DGroup
          </Button>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">{selected.name}</h3>
              <GroupTypeBadge groupType={selected.groupType} />
            </div>
            <p className="text-sm text-muted-foreground">Led by {selected.leader.firstName} {selected.leader.lastName}</p>
          </div>
          <dl className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm [&>dt]:text-muted-foreground [&>dd]:break-words">
            <dt>Schedule</dt><dd>{dGroupScheduleLabel(selected)}</dd>
            <dt>Meeting format</dt><dd>{selected.meetingFormat === "InPerson" ? "In person" : selected.meetingFormat ?? "Not set"}</dd>
            <dt>Location</dt><dd>{selected.locationCity || "Not set"}</dd>
            <dt>Life stages</dt><dd>{selected.lifeStages.map((stage) => stage.name).join(", ") || "All life stages"}</dd>
            <dt>Gender focus</dt><dd>{selected.genderFocus ?? "Not set"}</dd>
            <dt>Languages</dt><dd>{selected.language.join(", ") || "Not set"}</dd>
            <dt>Age range</dt><dd>{selected.ageRangeMin != null && selected.ageRangeMax != null
              ? `${selected.ageRangeMin}–${selected.ageRangeMax}`
              : selected.ageRangeMin != null ? `${selected.ageRangeMin}+`
              : selected.ageRangeMax != null ? `Up to ${selected.ageRangeMax}` : "All ages"}</dd>
            <dt>Members</dt><dd>{selected._count.members}{selected.memberLimit != null ? ` / ${selected.memberLimit}` : " (no limit)"}</dd>
          </dl>
          {selected.status === "Pending" && (
            <p className="text-sm text-muted-foreground">Adding a member will activate this pending DGroup.</p>
          )}
          {ownGroup || full ? (
            <p role="status" className="text-sm text-destructive">
              {ownGroup ? "A leader cannot join their own DGroup. Choose another DGroup." : "This DGroup is full. Choose another DGroup."}
            </p>
          ) : (
            <p className="border-t pt-4 text-sm">Add <strong>{memberName}</strong> to <strong>{selected.name}</strong> as a member?</p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor={searchId}>Member or DGroup name</Label>
            <div className="relative">
              <IconSearch className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
              <Input
                ref={inputRef}
                id={searchId}
                className="pl-9"
                placeholder="Search by name…"
                maxLength={100}
                value={query}
                onChange={(event) => {
                  const next = event.target.value
                  setQuery(next)
                  if (next.trim() !== search) setResult(null)
                }}
              />
            </div>
            <p className="text-xs text-muted-foreground">Find a DGroup by its name, leader, or an existing member.</p>
          </div>
          <div className="max-h-64 min-h-24 overflow-y-auto rounded-md border p-1" aria-busy={searching}>
            {search.length < 2 ? (
              <p className="p-3 text-sm text-muted-foreground">Enter at least 2 characters to search.</p>
            ) : searching ? (
              <div role="status" className="space-y-3 p-3">
                <span className="sr-only">Searching DGroups…</span>
                <Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" />
              </div>
            ) : result && !result.success ? (
              <div className="space-y-2 p-3">
                <p role="alert" className="text-sm text-destructive">{result.error}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => { setResult(null); setRetry((value) => value + 1) }}>Try again</Button>
              </div>
            ) : result?.success && result.data.length > 0 ? (
              <ul aria-label="DGroup search results" className="space-y-1">
                {result.data.map((group) => (
                  <li key={group.id}>
                    <Button type="button" variant="ghost" className="h-auto w-full flex-col items-start gap-1 whitespace-normal px-3 py-2 text-left" onClick={() => setSelected(group)}>
                      <span className="font-medium">{group.name}</span>
                      <span className="text-xs font-normal text-muted-foreground">Led by {group.leader.firstName} {group.leader.lastName} · {group._count.members} members</span>
                    </Button>
                  </li>
                ))}
                {result.data.length === 20 && <li className="px-3 py-2 text-xs text-muted-foreground">Showing the first 20 DGroups. Refine your search to see more.</li>}
              </ul>
            ) : (
              <p role="status" className="p-3 text-sm text-muted-foreground">No DGroups found. Try another member or DGroup name.</p>
            )}
          </div>
        </div>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>Cancel</Button>
        {selected && (
          <Button type="button" disabled={saving || full || ownGroup} onClick={() => { void onConfirm(selected) }}>
            {saving && <IconLoader className="size-4 animate-spin" aria-hidden="true" />}
            {saving ? "Adding…" : "Confirm addition"}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}
