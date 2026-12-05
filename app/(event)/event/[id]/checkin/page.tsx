import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { db } from "@/lib/db"
import { ministryLabel } from "@/lib/events/ministry-label"
import { buildCheckinStats } from "@/lib/checkin-stats"
import { DetailPageHeader } from "@/components/detail-page-header"
import { CheckinAttendeesTable } from "./checkin-attendees-table"
import { CheckinSummary } from "./checkin-summary"
import { auth } from "@/lib/auth"
import { canExport, canImport } from "@/lib/permissions"

export const metadata: Metadata = {
  title: "Check-in",
}

async function getCheckinData(eventId: string) {
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      type: true,
      startDate: true,
      allMinistries: true,
      ministries: { include: { ministry: { select: { name: true } } } },
    },
  })

  if (!event) return null

  const [attendedRegistrants, attendedVolunteers, eventVolunteers, registrations, breakoutGroups] =
    await Promise.all([
      db.eventRegistrant.findMany({
        where: { eventId, attendedAt: { not: null } },
        select: {
          id: true,
          memberId: true,
          firstName: true,
          lastName: true,
          attendedAt: true,
          registrationSource: true,
          breakoutGroupMemberships: { where: { breakoutGroup: { eventId } }, select: { breakoutGroupId: true, breakoutGroup: { select: { name: true } } } },
          member: { select: { firstName: true, lastName: true, gender: true } },
          guest: { select: { firstName: true, lastName: true, gender: true } },
        },
      }),
      db.volunteer.findMany({
        where: { eventId, attendedAt: { not: null } },
        select: {
          id: true,
          memberId: true,
          attendedAt: true,
          member: { select: { firstName: true, lastName: true, gender: true } },
        },
      }),
      db.volunteer.findMany({ where: { eventId }, select: { memberId: true } }),
      db.eventRegistrant.findMany({
        where: { eventId },
        select: {
          id: true,
          registrationSource: true,
          attendedAt: true,
        },
      }),
      db.breakoutGroup.findMany({ where: { eventId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    ])

  return { event, attendedRegistrants, attendedVolunteers, eventVolunteers, registrations, breakoutGroups }
}

export default async function CheckinPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const [data, session] = await Promise.all([getCheckinData(id), auth()])
  // Check-in screen is OneTime-only — sessions handle MultiDay/Recurring attendance.
  if (!data || data.event.type !== "OneTime") notFound()

  const { event, attendedRegistrants, attendedVolunteers, eventVolunteers, registrations, breakoutGroups } = data
  const preRegistered = registrations.filter((r) => r.registrationSource === "PreRegistration")
  const preRegisteredPresent = preRegistered.filter((r) => r.attendedAt !== null).length
  const walkInsPresent = attendedRegistrants.filter((r) => r.registrationSource === "WalkIn").length
  const groupsByRegistrant = new Map(attendedRegistrants.map((r) => [r.id, r.breakoutGroupMemberships]))
  const sourceByRegistrant = new Map(attendedRegistrants.map((r) => [r.id, r.registrationSource]))

  const volunteerMemberIds = new Set(
    eventVolunteers
      .map((v) => v.memberId)
      .filter((memberId): memberId is string => memberId !== null),
  )

  const stats = buildCheckinStats(
    attendedRegistrants.map((r) => ({
      id: r.id,
      memberId: r.memberId,
      member: r.member,
      guest: r.guest,
      firstName: r.firstName,
      lastName: r.lastName,
      attendedAt: r.attendedAt!,
    })),
    attendedVolunteers.map((v) => ({
      id: v.id,
      memberId: v.memberId,
      member: v.member,
      attendedAt: v.attendedAt!,
    })),
    volunteerMemberIds,
  )
  const attendeeRows = stats.rows.map((row) => ({
    ...row,
    registrationSource:
      row.kind === "registrant" ? sourceByRegistrant.get(row.subjectId) ?? null : null,
    groups: (row.kind === "registrant" ? groupsByRegistrant.get(row.subjectId) ?? [] : []).map(
      (membership) => ({
        id: membership.breakoutGroupId,
        name: membership.breakoutGroup.name,
      }),
    ),
  }))

  const dateLabel = event.startDate.toLocaleDateString("en-PH", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })

  const ministryNames = ministryLabel(
    event.allMinistries,
    event.ministries.map((em) => em.ministry.name)
  )

  return (
    <>
      <DetailPageHeader
        title="Check-in"
        subtitle={
          <p className="text-sm text-muted-foreground">
            {ministryNames}
            {ministryNames && " · "}
            {dateLabel} · {stats.totalCount} checked in
          </p>
        }
      />

      <div className="flex flex-1 flex-col gap-6 p-6">
        <CheckinSummary
          stats={stats}
          walkInsPresent={walkInsPresent}
          preRegistered={preRegistered.length}
          preRegisteredPresent={preRegisteredPresent}
        />
        <CheckinAttendeesTable
          eventId={event.id}
          attendees={attendeeRows}
          breakoutGroups={breakoutGroups}
          canExport={canExport(session, "Events")}
          canImport={canImport(session, "Events")}
        />
      </div>
    </>
  )
}
