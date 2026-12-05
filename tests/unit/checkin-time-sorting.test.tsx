// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { CheckinAttendeesTable } from "@/app/(event)/event/[id]/checkin/checkin-attendees-table"
import { SessionAttendeesTable } from "@/app/(event)/event/[id]/sessions/[occurrenceId]/session-attendees-table"
import { ClusterCheckinClient } from "@/app/(event)/cluster/[id]/checkin/checkin-client"
import { TooltipProvider } from "@/components/ui/tooltip"

vi.mock("@/app/(event)/event/[id]/sessions/[occurrenceId]/attendee-actions", () => ({
  setAttendeeReturnerStatus: vi.fn(),
  removeSessionAttendee: vi.fn(),
}))
vi.mock("@/app/(event)/event/[id]/sessions/[occurrenceId]/sub-facilitator-actions", () => ({
  assignSubFacilitator: vi.fn(),
  removeSubFacilitator: vi.fn(),
}))
vi.mock("@/app/(dashboard)/events/cluster-actions", () => ({ removeClusterCheckin: vi.fn() }))

beforeAll(() => {
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})
afterEach(cleanup)

// Manila times, intentionally out of order. Identical visible minutes must
// retain timestamp precision; the next day's midnight must sort after tonight.
const arrivals = [
  { name: "Afternoon", at: "2026-12-05T13:00:00+08:00", label: "01:00 PM" },
  { name: "Next day", at: "2026-12-06T00:00:00+08:00", label: "12:00 AM" },
  { name: "Morning later", at: "2026-12-05T09:05:50+08:00", label: "09:05 AM" },
  { name: "Midnight", at: "2026-12-05T00:00:00+08:00", label: "12:00 AM" },
  { name: "Night", at: "2026-12-05T23:59:00+08:00", label: "11:59 PM" },
  { name: "Noon", at: "2026-12-05T12:00:00+08:00", label: "12:00 PM" },
  { name: "Morning earlier", at: "2026-12-05T09:05:10+08:00", label: "09:05 AM" },
]
const ascending = ["Midnight", "Morning earlier", "Morning later", "Noon", "Afternoon", "Night", "Next day"]

const attendees = arrivals.map(({ name, at, label }) => ({
  id: name,
  kind: "registrant" as const,
  subjectId: name,
  name,
  checkedInAt: new Date(at).getTime(),
  checkedInAtFormatted: label,
  isReturner: false,
  derivedIsReturner: false,
  hasStatusOverride: false,
  isMember: false,
  isVolunteer: false,
  gender: null,
  breakoutGroupIds: [],
  breakoutGroupNames: [],
  groups: [],
  registrationSource: "PreRegistration" as const,
}))

const surfaces = [
  {
    name: "one-time event",
    element: <CheckinAttendeesTable eventId="e1" attendees={attendees} breakoutGroups={[]} canExport={false} canImport={false} />,
    absent: [],
  },
  {
    name: "session",
    element: <SessionAttendeesTable eventId="e1" occurrenceId="s1" sessionRegistrationEnabled={false} attendees={attendees} sessionRegistrations={[]} breakoutGroups={[]} breakoutStats={[]} volunteerOptions={[]} totalRegistrants={attendees.length} canEdit={false} />,
    absent: [],
  },
  {
    name: "event day",
    element: <ClusterCheckinClient
      clusterId="c1"
      events={[{ id: "e1", name: "Event" }]}
      hasCheckinEvents
      people={[
        ...attendees.map((a) => ({
          ...a,
          key: a.id,
          phone: null,
          events: [{ eventId: "e1", eventName: "Event", registrantId: a.id, kind: "Registrant" as const, checkedIn: true }],
        })),
        ...["Absent A", "Absent B"].map((name) => ({
          key: name, name, phone: null, isMember: false, isVolunteer: false, gender: null,
          checkedInAt: null, checkedInAtFormatted: null,
          events: [{ eventId: "e1", eventName: "Event", registrantId: name, kind: "Registrant" as const, checkedIn: false }],
        })),
      ]}
    />,
    absent: ["Absent A", "Absent B"],
  },
]

describe.each(surfaces)("$name check-in time sorting", ({ element, absent }) => {
  it("sorts chronologically in both directions without changing the displayed times", () => {
    const { container } = render(<TooltipProvider>{element}</TooltipProvider>)
    const table = within(container.querySelector("table")!)
    const names = () => Array.from(container.querySelectorAll("tbody tr td:first-child"), (cell) => cell.textContent)
    const labels = () => Array.from(container.querySelectorAll("tbody tr"), (row) => row.lastElementChild?.textContent)

    fireEvent.click(table.getByRole("button", { name: "Sort by Checked in at ascending" }))
    expect(names()).toEqual([...ascending, ...absent])
    expect(labels()).toEqual(["12:00 AM", "09:05 AM", "09:05 AM", "12:00 PM", "01:00 PM", "11:59 PM", "12:00 AM", ...absent.map(() => "—")])

    fireEvent.click(table.getByRole("button", { name: "Sort by Checked in at descending" }))
    expect(names()).toEqual([...ascending.toReversed(), ...absent])
  })
})
