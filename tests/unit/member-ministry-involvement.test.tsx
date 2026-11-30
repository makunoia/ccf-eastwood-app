// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { render, screen, within } from "@testing-library/react"

import {
  MemberMinistryInvolvement,
  type MemberMinistryInvolvementRow,
} from "@/app/(dashboard)/members/[id]/member-ministry-involvement"

function involvement(
  overrides: Partial<MemberMinistryInvolvementRow> = {},
): MemberMinistryInvolvementRow {
  return {
    id: "vol-1",
    status: "Confirmed",
    event: {
      id: "event-1",
      name: "Leadership Summit",
      startDate: new Date("2026-04-06T00:00:00.000Z"),
      allMinistries: false,
    },
    ministries: [{ id: "ministry-1", name: "Young Professionals" }],
    committee: { name: "Registration" },
    preferredRole: { name: "Greeter" },
    assignedRole: { name: "Team Lead" },
    clusters: [{ id: "cluster-1", name: "Eastwood Event Day", canOpen: true }],
    canOpenEvent: true,
    ...overrides,
  }
}

describe("MemberMinistryInvolvement", () => {
  it("lists the event, ministry, committee, assigned role, Event Day, and status", () => {
    render(<MemberMinistryInvolvement rows={[involvement()]} canOpenMinistries />)

    const table = screen.getByRole("table", { name: "Volunteer ministry involvement" })
    expect(within(table).getByText("Registration")).toBeTruthy()
    expect(within(table).getByText("Team Lead")).toBeTruthy()
    expect(within(table).getByText("Confirmed")).toBeTruthy()
    expect(within(table).getByText("Apr 6, 2026")).toBeTruthy()

    expect(screen.getByRole("link", { name: "Leadership Summit" }).getAttribute("href"))
      .toBe("/event/event-1")
    expect(screen.getByRole("link", { name: "Young Professionals" }).getAttribute("href"))
      .toBe("/ministries/ministry-1")
    expect(screen.getByRole("link", { name: "Eastwood Event Day" }).getAttribute("href"))
      .toBe("/cluster/cluster-1")
  })

  it("labels church-wide involvement without inventing a ministry link", () => {
    render(
      <MemberMinistryInvolvement
        rows={[
          involvement({
            event: {
              id: "event-2",
              name: "Church Anniversary",
              startDate: new Date("2026-05-01T00:00:00.000Z"),
              allMinistries: true,
            },
          }),
        ]}
        canOpenMinistries
      />,
    )

    expect(screen.getByText("All ministries")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Young Professionals" })).toBeNull()
  })

  it("shows ministry-agnostic and independent assignments clearly", () => {
    render(
      <MemberMinistryInvolvement
        rows={[
          involvement({
            ministries: [],
            clusters: [],
            assignedRole: null,
            canOpenEvent: false,
          }),
        ]}
        canOpenMinistries={false}
      />,
    )

    expect(screen.getByText("Ministry-agnostic")).toBeTruthy()
    expect(screen.getByText("None")).toBeTruthy()
    expect(screen.getByText("(preferred)")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Leadership Summit" })).toBeNull()
  })

  it("does not link an Event Day outside the staff member's event scope", () => {
    render(
      <MemberMinistryInvolvement
        rows={[
          involvement({
            clusters: [{ id: "cluster-1", name: "Restricted Event Day", canOpen: false }],
          }),
        ]}
        canOpenMinistries
      />,
    )

    expect(screen.getByText("Restricted Event Day")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Restricted Event Day" })).toBeNull()
  })

  it("keeps wide involvement details horizontally reachable", () => {
    const { container } = render(
      <MemberMinistryInvolvement rows={[involvement()]} canOpenMinistries />,
    )

    expect(container.querySelector(".overflow-x-auto")).toBeTruthy()
  })

  it("explains the empty state", () => {
    render(<MemberMinistryInvolvement rows={[]} canOpenMinistries />)

    expect(screen.getByText("No ministry involvement yet")).toBeTruthy()
    expect(screen.getByText("Volunteer assignments will appear here.")).toBeTruthy()
  })
})
