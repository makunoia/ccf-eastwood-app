import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { UserCheck, UserPlus, Users } from "lucide-react"
import { db } from "@/lib/db"
import { ministryLabel } from "@/lib/events/ministry-label"
import { buildCheckinStats } from "@/lib/checkin-stats"
import { DetailPageHeader } from "@/components/detail-page-header"
import { StatCard } from "@/components/session-stat-card"
import { CheckinAttendeesTable } from "./checkin-attendees-table"
import { auth } from "@/lib/auth"
import { canExport, canImport } from "@/lib/permissions"
import { ImportAttendanceButton } from "./import-button"
import Link from "next/link"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PreRegistrationRoster } from "@/components/events/pre-registration-roster"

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
          memberId: true,
          guestId: true,
          firstName: true,
          lastName: true,
          registrationSource: true,
          attendedAt: true,
          member: { select: { firstName: true, lastName: true } },
          guest: { select: { firstName: true, lastName: true } },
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
  const preRegistrationRows = preRegistered.map((registrant) => {
    const profile = registrant.member ?? registrant.guest
    const name = profile
      ? `${profile.firstName} ${profile.lastName}`.trim()
      : `${registrant.firstName ?? ""} ${registrant.lastName ?? ""}`.trim()
    return {
      registrantId: registrant.id,
      personKey: registrant.memberId
        ? `member:${registrant.memberId}`
        : registrant.guestId
          ? `guest:${registrant.guestId}`
          : `registrant:${registrant.id}`,
      name: name || "Unknown",
      isMember: !!registrant.memberId,
      checkedIn: registrant.attendedAt !== null,
    }
  })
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
        {canImport(session, "Events") && <div><ImportAttendanceButton eventId={event.id} /></div>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard
            label="Total"
            value={stats.totalCount}
            icon={<Users className="size-4" />}
            genderBar={{ men: stats.menCount, women: stats.womenCount }}
          />
          <StatCard label="New" value={stats.newCount} icon={<UserPlus className="size-4" />} />
          <StatCard
            label="Participants"
            value={stats.participantCount}
            icon={<Users className="size-4" />}
          />
          <StatCard
            label="Volunteers"
            value={stats.volunteersPresent}
            icon={<UserCheck className="size-4" />}
          />
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <StatCard label="Pre-registered" value={preRegistered.length} icon={<Users className="size-4" />} />
          <StatCard label="Pre-registered checked in" value={preRegisteredPresent} icon={<UserCheck className="size-4" />} />
          <StatCard label="Pre-registered absent" value={preRegistered.length - preRegisteredPresent} icon={<Users className="size-4" />} />
        </div>
        <p className="text-xs text-muted-foreground">Older registration sources may be estimated from registration and check-in times.</p>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <Link className="underline underline-offset-4" href={`/event/${id}/registrants?source=walk-in`}>View walk-ins</Link>
        </div>
        <Tabs defaultValue="attendees" className="space-y-3">
          <TabsList variant="line">
            <TabsTrigger value="attendees" className="after:-bottom-px">
              Attendees
            </TabsTrigger>
            <TabsTrigger value="preRegistration" className="after:-bottom-px">
              Pre-registered ({preRegistered.length})
            </TabsTrigger>
          </TabsList>
          <TabsContent value="attendees" className="mt-0">
            <CheckinAttendeesTable eventId={event.id} attendees={stats.rows.map((row) => ({ ...row, registrationSource: row.kind === "registrant" ? sourceByRegistrant.get(row.subjectId) ?? null : null, groups: (row.kind === "registrant" ? groupsByRegistrant.get(row.subjectId) ?? [] : []).map((m) => ({ id: m.breakoutGroupId, name: m.breakoutGroup.name })) }))} breakoutGroups={breakoutGroups} canExport={canExport(session, "Events")} />
          </TabsContent>
          <TabsContent value="preRegistration" className="mt-0">
            <PreRegistrationRoster
              eventId={event.id}
              rows={preRegistrationRows}
              tableKey="event.one-time-pre-registrations"
            />
          </TabsContent>
        </Tabs>
      </div>
    </>
  )
}
