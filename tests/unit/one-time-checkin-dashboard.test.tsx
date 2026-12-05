// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import { db } from "@/lib/db"
import CheckinPage from "@/app/(event)/event/[id]/checkin/page"

vi.mock("@/lib/db", () => ({
  db: {
    $disconnect: vi.fn(),
    event: { findUnique: vi.fn() },
    eventRegistrant: { findMany: vi.fn() },
    volunteer: { findMany: vi.fn() },
    breakoutGroup: { findMany: vi.fn() },
  },
}))

vi.mock("@/components/detail-page-header", () => ({ DetailPageHeader: () => null }))
vi.mock("@/app/(event)/event/[id]/checkin/checkin-attendees-table", () => ({
  CheckinAttendeesTable: () => null,
}))

const arrivedAt = new Date("2026-06-20T02:00:00Z")

function registration(id: string, source: "PreRegistration" | "WalkIn", present = true, guest = false) {
  const person = { firstName: id, lastName: "Attendee", gender: null }
  return {
    id,
    registrationSource: source,
    attendedAt: present ? arrivedAt : null,
    memberId: guest ? null : `member-${id}`,
    member: guest ? null : person,
    guest: guest ? person : null,
    firstName: null,
    lastName: null,
    breakoutGroupMemberships: [],
  }
}

function expectMetric(group: "Attendance" | "Pre-registration", label: string, value: number) {
  const region = screen.getByRole("region", { name: group })
  const metric = within(region).getByText(label).closest("div")!
  expect(within(metric).getByText(value.toLocaleString())).toBeTruthy()
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(db.event.findUnique).mockResolvedValue({
    id: "event-1",
    type: "OneTime",
    startDate: arrivedAt,
    allMinistries: true,
    ministries: [],
  } as never)
  vi.mocked(db.eventRegistrant.findMany).mockResolvedValue([])
  vi.mocked(db.volunteer.findMany).mockResolvedValue([])
  vi.mocked(db.breakoutGroup.findMany).mockResolvedValue([])
})

afterEach(cleanup)

describe("One-time check-in dashboard", () => {
  it("shows walk-ins beside unambiguous total and pre-registration counts", async () => {
    const registrations = [
      ...Array.from({ length: 180 }, (_, i) => registration(`pre-${i}`, "PreRegistration", i < 121, i < 42)),
      ...Array.from({ length: 31 }, (_, i) => registration(`walk-${i}`, "WalkIn")),
      // A walk-in registration without attendance must not inflate arrivals.
      registration("walk-absent", "WalkIn", false),
    ]
    vi.mocked(db.eventRegistrant.findMany)
      .mockResolvedValueOnce(registrations.filter((r) => r.attendedAt !== null) as never)
      .mockResolvedValueOnce(registrations as never)

    render(await CheckinPage({ params: Promise.resolve({ id: "event-1" }) }))

    expectMetric("Attendance", "Checked in", 152)
    expectMetric("Attendance", "Walk-ins", 31)
    expectMetric("Attendance", "New guests", 42)
    expectMetric("Attendance", "Participants", 152)
    expectMetric("Attendance", "Volunteers", 0)
    expectMetric("Pre-registration", "Registered", 180)
    expectMetric("Pre-registration", "Checked in", 121)
    expectMetric("Pre-registration", "Not checked in", 59)
    const subsets = screen.getByRole("heading", { name: "Included in attendance" }).parentElement!
    expect(within(subsets).getByText("Walk-ins")).toBeTruthy()
    expect(within(subsets).getByText("New guests")).toBeTruthy()
    expect(screen.getByText("Registered before arrival. Excludes walk-ins.")).toBeTruthy()
    expect(screen.queryByText("Pre-registered checked in")).toBeNull()
    expect(screen.queryByText("Pre-registered not checked in")).toBeNull()
  })

  it("does not mistake volunteer-only attendance for walk-ins", async () => {
    vi.mocked(db.volunteer.findMany)
      .mockResolvedValueOnce([{
        id: "volunteer-1",
        memberId: "member-volunteer",
        member: { firstName: "Vera", lastName: "Volunteer", gender: "Female" },
        attendedAt: arrivedAt,
      }] as never)
      .mockResolvedValueOnce([{ memberId: "member-volunteer" }] as never)

    render(await CheckinPage({ params: Promise.resolve({ id: "event-1" }) }))

    expectMetric("Attendance", "Checked in", 1)
    expectMetric("Attendance", "Volunteers", 1)
    expectMetric("Attendance", "Walk-ins", 0)
    expectMetric("Pre-registration", "Checked in", 0)
    expect(screen.getByText("0 men · 1 woman")).toBeTruthy()
  })

  it("keeps the walk-in count visible when nobody has checked in", async () => {
    render(await CheckinPage({ params: Promise.resolve({ id: "event-1" }) }))

    expectMetric("Attendance", "Checked in", 0)
    expectMetric("Attendance", "Walk-ins", 0)
    expectMetric("Pre-registration", "Registered", 0)
    expectMetric("Pre-registration", "Not checked in", 0)
  })
})
