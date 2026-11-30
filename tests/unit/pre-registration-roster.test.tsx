// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { PreRegistrationRoster } from "@/components/events/pre-registration-roster"

Element.prototype.scrollIntoView ??= () => {}

const rows = [
  {
    registrantId: "present",
    name: "Maria Santos",
    isMember: true,
    checkedIn: true,
  },
  {
    registrantId: "absent",
    name: "Juan Dela Cruz",
    isMember: false,
    checkedIn: false,
  },
]

describe("pre-registration roster", () => {
  it("uses pre-registration language and links to the event registrant", () => {
    render(<PreRegistrationRoster eventId="event-1" rows={rows} />)

    expect(screen.getByText("Pre-registration")).toBeTruthy()
    expect(screen.getAllByText("Pre-registered")).toHaveLength(2)
    expect(screen.getByRole("link", { name: "Maria Santos" }).getAttribute("href")).toBe(
      "/event/event-1/registrants/present",
    )
  })

  it("filters pre-registrations by attendance", () => {
    render(<PreRegistrationRoster eventId="event-1" rows={rows} />)

    fireEvent.click(screen.getByRole("button", { name: "Filters" }))
    fireEvent.click(screen.getByRole("combobox", { name: "Attendance" }))
    fireEvent.click(screen.getByRole("option", { name: "Not checked in" }))

    expect(screen.queryByText("Maria Santos")).toBeNull()
    expect(screen.getByText("Juan Dela Cruz")).toBeTruthy()
  })
})
