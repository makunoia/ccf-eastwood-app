// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import { CheckinAttendeesTable } from "@/app/(event)/event/[id]/checkin/checkin-attendees-table"

beforeAll(() => {
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.setPointerCapture ??= () => {}
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})

const base = {
  checkedInAt: new Date("2026-12-05T21:19:00+08:00").getTime(),
  checkedInAtFormatted: "09:19 PM",
  isReturner: true,
  isMember: true,
  isVolunteer: false,
  gender: null,
  groups: [],
}

describe("One-time check-in attendees", () => {
  it("shows registration source in the attendee table", () => {
    const { container } = render(
      <CheckinAttendeesTable
        eventId="event-1"
        breakoutGroups={[]}
        canExport={false}
        canImport={false}
        attendees={[
          {
            ...base,
            id: "pre-registered",
            kind: "registrant",
            subjectId: "registrant-1",
            name: "Ana Reyes",
            registrationSource: "PreRegistration",
          },
          {
            ...base,
            id: "walk-in",
            kind: "registrant",
            subjectId: "registrant-2",
            name: "Ben Cruz",
            registrationSource: "WalkIn",
          },
        ]}
      />,
    )

    const headers = Array.from(container.querySelectorAll("thead th")).map((cell) =>
      cell.textContent?.trim(),
    )
    expect(headers).toContain("Source")
    expect(screen.getAllByText("Pre-registered").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Walk-in").length).toBeGreaterThan(0)
  })
})
