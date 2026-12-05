"use client"

import { useMemo, useState } from "react"
import { type ColumnDef } from "@tanstack/react-table"
import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { DataTable } from "@/components/ui/data-table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { CheckinAttendeeRow } from "@/lib/checkin-stats"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { ChevronDown } from "lucide-react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { downloadCSV } from "@/lib/csv-export"
import { ImportAttendanceWizard } from "./import-button"

type TypeFilter = "all" | "member" | "guest" | "volunteer"

const linkClassName =
  "font-medium underline decoration-dashed underline-offset-2 decoration-foreground/50 hover:decoration-foreground transition-colors"

function attendeeHref(eventId: string, a: CheckinAttendeeRow): string {
  return a.kind === "volunteer"
    ? `/event/${eventId}/volunteers/${a.subjectId}`
    : `/event/${eventId}/registrants/${a.subjectId}`
}

function TypeBadge({ a }: { a: CheckinAttendeeRow }) {
  if (a.isVolunteer) {
    return (
      <Badge variant="outline" className="border-amber-400 text-amber-600">
        Volunteer
      </Badge>
    )
  }
  if (a.isMember) return <Badge variant="secondary">Member</Badge>
  return <Badge variant="outline">Guest</Badge>
}

type Attendee = CheckinAttendeeRow & { registrationSource: "PreRegistration" | "WalkIn" | null; groups: { id: string; name: string }[] }

function registrationSourceLabel(source: Attendee["registrationSource"]): string {
  if (source === "WalkIn") return "Walk-in"
  if (source === "PreRegistration") return "Pre-registered"
  return ""
}

function buildColumns(eventId: string): ColumnDef<Attendee>[] {
  return [
    {
      accessorKey: "name",
      header: "Name",
      meta: { label: "Name", width: "name", locked: true },
      cell: ({ row }) => (
        <Link href={attendeeHref(eventId, row.original)} className={linkClassName}>
          {row.original.name ?? (
            <span className="text-muted-foreground italic">No name</span>
          )}
        </Link>
      ),
    },
    {
      id: "status",
      accessorFn: (row) => (row.isReturner ? "Returning" : "New"),
      header: "Status",
      meta: { label: "Status", width: "narrow" },
      cell: ({ row }) =>
        row.original.isReturner ? <Badge variant="secondary">Returning</Badge> : <Badge>New</Badge>,
    },
    {
      id: "type",
      accessorFn: (row) => (row.isVolunteer ? "Volunteer" : row.isMember ? "Member" : "Guest"),
      header: "Type",
      meta: { label: "Type", width: "status" },
      cell: ({ row }) => <TypeBadge a={row.original} />,
    },
    {
      id: "registrationSource",
      accessorFn: (row) => registrationSourceLabel(row.registrationSource),
      header: "Source",
      meta: { label: "Source", width: "status" },
      cell: ({ row }) => {
        const source = row.original.registrationSource
        if (!source) return "—"
        return (
          <Badge variant={source === "WalkIn" ? "outline" : "secondary"}>
            {registrationSourceLabel(source)}
          </Badge>
        )
      },
    },
    {
      id: "breakout",
      header: "Breakout group",
      accessorFn: (row) => row.groups.map((group) => group.name).join(", "),
      meta: { label: "Breakout group", width: "name" },
      cell: ({ row }) => row.original.groups.map((group) => group.name).join(", ") || "—",
    },
    {
      // Preserve the saved column id, but sort instants rather than AM/PM text.
      id: "checkedInAtFormatted",
      accessorFn: (row) => row.checkedInAt,
      sortingFn: "basic",
      sortDescFirst: false,
      header: "Checked in at",
      meta: { label: "Checked in at", width: "date" },
      cell: ({ row }) => (
        <span className="text-muted-foreground">{row.original.checkedInAtFormatted}</span>
      ),
    },
  ]
}

export function CheckinAttendeesTable({
  eventId,
  attendees,
  breakoutGroups,
  canExport,
  canImport,
}: {
  eventId: string
  attendees: Attendee[]
  breakoutGroups: { id: string; name: string }[]
  canExport: boolean
  canImport: boolean
}) {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all")
  const [groupFilter, setGroupFilter] = useState("all")
  const [importOpen, setImportOpen] = useState(false)
  const columns = useMemo(() => buildColumns(eventId), [eventId])

  const filtered = useMemo(
    () =>
      attendees.filter((a) => {
        if (typeFilter === "member" && (!a.isMember || a.isVolunteer)) return false
        if (typeFilter === "guest" && (a.isMember || a.isVolunteer)) return false
        if (typeFilter === "volunteer" && !a.isVolunteer) return false
        if (groupFilter !== "all" && !a.groups.some((group) => group.id === groupFilter)) return false
        return true
      }),
    [attendees, typeFilter, groupFilter],
  )

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 rounded-md border bg-muted/30 p-3 lg:flex-row lg:items-center">
        <ToggleGroup
          type="single"
          value={typeFilter}
          onValueChange={(v) => setTypeFilter((v || "all") as TypeFilter)}
          className="flex-wrap justify-start gap-1"
        >
          <ToggleGroupItem value="all" className="h-9 px-3 text-xs">
            All
          </ToggleGroupItem>
          <ToggleGroupItem value="member" className="h-9 px-3 text-xs">
            Members
          </ToggleGroupItem>
          <ToggleGroupItem value="guest" className="h-9 px-3 text-xs">
            Guests
          </ToggleGroupItem>
          <ToggleGroupItem value="volunteer" className="h-9 px-3 text-xs">
            Volunteers
          </ToggleGroupItem>
        </ToggleGroup>
        <div className="flex flex-col gap-2 sm:flex-row lg:ml-auto">
          {breakoutGroups.length > 0 && (
            <Select value={groupFilter} onValueChange={setGroupFilter}>
              <SelectTrigger className="w-full sm:w-52" aria-label="Filter by breakout group">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All breakout groups</SelectItem>
                {breakoutGroups.map((group) => (
                  <SelectItem key={group.id} value={group.id}>{group.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {(canImport || canExport) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">Import / Export <ChevronDown /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canImport && <DropdownMenuItem onSelect={() => setImportOpen(true)}>Import attendance</DropdownMenuItem>}
                {canExport && <DropdownMenuItem
              onSelect={() =>
                downloadCSV(
                  "check-in-attendees",
                  ["Name", "Type", "Status", "Registration source", "Breakout group", "Checked in at"],
                  filtered.map((attendee) => [
                    attendee.name,
                    attendee.isVolunteer ? "Volunteer" : attendee.isMember ? "Member" : "Guest",
                    attendee.isReturner ? "Returning" : "New",
                    registrationSourceLabel(attendee.registrationSource),
                    attendee.groups.map((group) => group.name).join(", "),
                    attendee.checkedInAtFormatted,
                  ]),
                )
              }
            >
              Export shown attendees
            </DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {canImport && <ImportAttendanceWizard eventId={eventId} open={importOpen} onOpenChange={setImportOpen} />}

      {attendees.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted-foreground">
          <p className="text-sm">No one has checked in yet.</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-10 text-muted-foreground">
          <p className="text-sm">No attendees match the current filter.</p>
        </div>
      ) : (
        <>
          {/* Mobile card list */}
          <div className="divide-y rounded-lg border sm:hidden">
            {filtered.map((a) => (
              <div key={a.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Link href={attendeeHref(eventId, a)} className={`truncate text-sm ${linkClassName}`}>
                    {a.name ?? <span className="text-muted-foreground italic">No name</span>}
                  </Link>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <TypeBadge a={a} />
                    {a.registrationSource && (
                      <Badge variant={a.registrationSource === "WalkIn" ? "outline" : "secondary"}>
                        {registrationSourceLabel(a.registrationSource)}
                      </Badge>
                    )}
                    {a.groups.map((group) => (
                      <Badge key={group.id} variant="outline">{group.name}</Badge>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {a.isReturner ? (
                    <Badge variant="secondary">Returning</Badge>
                  ) : (
                    <Badge>New</Badge>
                  )}
                  <span className="text-xs text-muted-foreground">{a.checkedInAtFormatted}</span>
                </div>
              </div>
            ))}
          </div>
          {/* Desktop table */}
          <div className="hidden sm:flex sm:flex-1 sm:flex-col">
            <DataTable
              tableKey="event.checkin-attendees"
              rowLabel={{ one: "attendee", many: "attendees" }}
              columns={columns}
              data={filtered}
              hidePagination
            />
          </div>
        </>
      )}
    </div>
  )
}
