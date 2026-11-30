"use client"

import { useState } from "react"
import Link from "next/link"
import type { ColumnDef } from "@tanstack/react-table"
import { Badge } from "@/components/ui/badge"
import { DataTable } from "@/components/ui/data-table"
import { FilterBar, FilterField } from "@/components/filter-bar"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export type PreRegistrationRow = {
  registrantId: string
  personKey?: string
  name: string
  isMember: boolean
  checkedIn: boolean
}

export function PreRegistrationRoster({
  eventId,
  rows,
  tableKey = "event.pre-registrations",
}: {
  eventId: string
  rows: PreRegistrationRow[]
  tableKey?: string
}) {
  const [search, setSearch] = useState("")
  const [attendance, setAttendance] = useState("all")
  const columns: ColumnDef<PreRegistrationRow>[] = [
    {
      id: "name",
      accessorKey: "name",
      header: "Name",
      meta: { label: "Name", width: "name", locked: true },
      cell: ({ row }) => (
        <Link
          href={`/event/${eventId}/registrants/${row.original.registrantId}`}
          className="font-medium underline decoration-dashed underline-offset-2 decoration-foreground/50 transition-colors hover:decoration-foreground"
        >
          {row.original.name}
        </Link>
      ),
    },
    {
      id: "type",
      header: "Type",
      meta: { label: "Type", width: "status" },
      cell: ({ row }) => (row.original.isMember ? "Member" : "Guest"),
    },
    {
      id: "preRegistration",
      header: "Pre-registration",
      meta: { label: "Pre-registration", width: "status" },
      cell: () => <Badge variant="secondary">Pre-registered</Badge>,
    },
    {
      id: "attendance",
      header: "Attendance",
      meta: { label: "Attendance", width: "status" },
      cell: ({ row }) => (row.original.checkedIn ? "Checked in" : "Not checked in"),
    },
  ]
  const filtered = rows.filter(
    (row) =>
      row.name.toLowerCase().includes(search.toLowerCase()) &&
      (attendance === "all" || row.checkedIn === (attendance === "present")),
  )

  return (
    <div className="space-y-4">
      <FilterBar
        searchValue={search}
        onSearch={setSearch}
        searchPlaceholder="Search pre-registrations…"
        activeCount={attendance === "all" ? 0 : 1}
        hasActive={!!search || attendance !== "all"}
        onClear={() => {
          setSearch("")
          setAttendance("all")
        }}
      >
        <FilterField label="Attendance">
          <Select value={attendance} onValueChange={setAttendance}>
            <SelectTrigger aria-label="Attendance">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All pre-registrations</SelectItem>
              <SelectItem value="present">Checked in</SelectItem>
              <SelectItem value="absent">Not checked in</SelectItem>
            </SelectContent>
          </Select>
        </FilterField>
      </FilterBar>
      <DataTable
        columns={columns}
        data={filtered}
        tableKey={tableKey}
        rowLabel={{ one: "participant", many: "participants" }}
      />
    </div>
  )
}
