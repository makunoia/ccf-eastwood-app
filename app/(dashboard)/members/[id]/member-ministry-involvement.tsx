import Link from "next/link"
import { IconBuilding } from "@tabler/icons-react"

import type { VolunteerStatus } from "@/app/generated/prisma/client"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

export type MemberMinistryInvolvementRow = {
  id: string
  status: VolunteerStatus
  event: {
    id: string
    name: string
    startDate: Date
    allMinistries: boolean
  }
  ministries: { id: string; name: string }[]
  committee: { name: string }
  preferredRole: { name: string }
  assignedRole: { name: string } | null
  clusters: { id: string; name: string; canOpen: boolean }[]
  canOpenEvent: boolean
}

const STATUS_VARIANT: Record<
  VolunteerStatus,
  "default" | "secondary" | "destructive"
> = {
  Confirmed: "default",
  Pending: "secondary",
  Rejected: "destructive",
}

const identifierLinkClass =
  "font-medium underline decoration-dashed underline-offset-2 decoration-foreground/50 transition-colors hover:decoration-foreground"

function formatEventDate(date: Date) {
  return date.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })
}

function MinistryNames({
  row,
  canOpenMinistries,
}: {
  row: MemberMinistryInvolvementRow
  canOpenMinistries: boolean
}) {
  if (row.event.allMinistries) return <span>All ministries</span>

  if (row.ministries.length === 0) {
    return <span className="text-muted-foreground">Ministry-agnostic</span>
  }

  return (
    <span>
      {row.ministries.map((ministry, index) => (
        <span key={ministry.id}>
          {index > 0 && ", "}
          {canOpenMinistries ? (
            <Link href={`/ministries/${ministry.id}`} className={identifierLinkClass}>
              {ministry.name}
            </Link>
          ) : (
            ministry.name
          )}
        </span>
      ))}
    </span>
  )
}

function EventDayNames({ row }: { row: MemberMinistryInvolvementRow }) {
  if (row.clusters.length === 0) {
    return <span className="text-muted-foreground">None</span>
  }

  return (
    <span>
      {row.clusters.map((cluster, index) => (
        <span key={cluster.id}>
          {index > 0 && ", "}
          {cluster.canOpen ? (
            <Link href={`/cluster/${cluster.id}`} className={identifierLinkClass}>
              {cluster.name}
            </Link>
          ) : (
            cluster.name
          )}
        </span>
      ))}
    </span>
  )
}

export function MemberMinistryInvolvement({
  rows,
  canOpenMinistries,
}: {
  rows: MemberMinistryInvolvementRow[]
  canOpenMinistries: boolean
}) {
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12 text-muted-foreground">
        <IconBuilding aria-hidden className="size-8" />
        <div className="text-center">
          <p className="text-sm font-medium text-foreground">No ministry involvement yet</p>
          <p className="mt-1 text-sm">Volunteer assignments will appear here.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-full overflow-x-auto rounded-lg border">
      <Table aria-label="Volunteer ministry involvement" className="min-w-[880px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Event</TableHead>
            <TableHead>Ministry</TableHead>
            <TableHead>Committee</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Event Day</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell className="whitespace-normal">
                <div className="min-w-44 max-w-64 break-words">
                  {row.canOpenEvent ? (
                    <Link href={`/event/${row.event.id}`} className={identifierLinkClass}>
                      {row.event.name}
                    </Link>
                  ) : (
                    <span className="font-medium">{row.event.name}</span>
                  )}
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatEventDate(row.event.startDate)}
                  </p>
                </div>
              </TableCell>
              <TableCell className="max-w-56 whitespace-normal break-words">
                <MinistryNames row={row} canOpenMinistries={canOpenMinistries} />
              </TableCell>
              <TableCell className="max-w-56 whitespace-normal break-words">
                {row.committee.name}
              </TableCell>
              <TableCell className="max-w-56 whitespace-normal break-words">
                {row.assignedRole?.name ?? (
                  <span className="text-muted-foreground">
                    {row.preferredRole.name} <span className="text-xs">(preferred)</span>
                  </span>
                )}
              </TableCell>
              <TableCell className="max-w-56 whitespace-normal break-words">
                <EventDayNames row={row} />
              </TableCell>
              <TableCell>
                <Badge variant={STATUS_VARIANT[row.status]}>{row.status}</Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
