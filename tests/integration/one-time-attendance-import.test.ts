import { afterAll, beforeEach, describe, expect, it } from "vitest"
import { db } from "@/lib/db"
import { checkOneTimeAttendanceDuplicates, importOneTimeAttendance } from "@/app/(event)/event/[id]/checkin/import-actions"

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE "Event", "Guest", "Member" RESTART IDENTITY CASCADE`
})
afterAll(async () => { await db.$disconnect() })

describe("one-time attendance import", () => {
  it("checks in an existing registrant, adds a walk-in, and skips repeated attendance", async () => {
    const event = await db.event.create({ data: { name: "Event", type: "OneTime", startDate: new Date(), endDate: new Date() } })
    const guest = await db.guest.create({ data: { firstName: "Pre", lastName: "Registered", email: "pre@example.com", language: [] } })
    const registration = await db.eventRegistrant.create({ data: { eventId: event.id, guestId: guest.id } })
    const matches = await checkOneTimeAttendanceDuplicates(event.id, [{ email: guest.email! }])
    expect(matches.success && matches.data[0]).toMatchObject({ existingId: guest.id, kind: "recognized" })
    const rows = [
      { mapped: { firstName: "Pre", lastName: "Registered", email: guest.email! }, resolution: "use-existing" as const, existingId: guest.id, existingType: "guest" as const },
      { mapped: { firstName: "Walk", lastName: "In", email: "walk@example.com" }, resolution: "create-new" as const },
    ]
    const imported = await importOneTimeAttendance(event.id, rows)
    expect(imported.success && imported.data).toMatchObject({ linked: 1, created: 1, skipped: 0 })
    expect(await db.eventRegistrant.findUnique({ where: { id: registration.id } })).toMatchObject({ registrationSource: "PreRegistration", attendedAt: expect.any(Date) })
    expect(await db.eventRegistrant.findFirst({ where: { eventId: event.id, guest: { email: "walk@example.com" } } })).toMatchObject({ registrationSource: "WalkIn", attendedAt: expect.any(Date) })
    const repeat = await importOneTimeAttendance(event.id, [rows[0]])
    expect(repeat.success && repeat.data.skipped).toBe(1)
  })
})
