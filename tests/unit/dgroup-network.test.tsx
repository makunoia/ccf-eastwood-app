// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { DGroupNetwork } from "@/app/(dashboard)/small-groups/dgroup-network"

afterEach(cleanup)

const person = (id: string, firstName: string, spouseId: string | null = null) => ({ id, firstName, lastName: "Person", spouseId, groupStatus: "Member" })
const groups = [
  { id: "parent", name: "Parent", parentGroupId: null, parentSatellite: null, groupType: "Couples" as const, status: "Active", leader: person("leader", "Leader"), members: [person("leader", "Leader", "spouse"), person("spouse", "Spouse", "leader"), person("member", "Member")] },
  { id: "child", name: "Child", parentGroupId: "parent", parentSatellite: null, groupType: "Regular" as const, status: "Active", leader: person("member", "Member"), members: [] },
  { id: "missing", name: "Missing leader group", parentGroupId: "parent", parentSatellite: null, groupType: "Regular" as const, status: "Active", leader: person("absent", "Absent"), members: [] },
]

describe("DGroup network", () => {
  it("pairs the leader's spouse, connects reporting groups to their leader, and keeps missing roster leaders visible", () => {
    render(<DGroupNetwork groups={groups} />)
    expect(screen.queryByText("Child")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Expand Parent" }))
    expect(screen.getByText(/Leader: Leader Person & Spouse Person/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "View details for Member Person" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "View details for Child" })).toBeTruthy()
    expect(screen.getByText(/Leader not on parent roster/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "View details for Missing leader group" })).toBeTruthy()
  })

  it("opens matching paths for search and lets the user collapse them", () => {
    render(<DGroupNetwork groups={groups} />)
    fireEvent.change(screen.getByLabelText("Find a group or person"), { target: { value: "Child" } })
    fireEvent.click(screen.getByRole("button", { name: /Child/ }))
    expect(screen.getByRole("button", { name: "View details for Child" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Collapse Parent" }))
    expect(screen.queryByRole("button", { name: "View details for Child" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Expand Parent" }))
    expect(screen.getByRole("button", { name: "View details for Child" })).toBeTruthy()
  })

  it("selects a node and moves it with the keyboard", () => {
    render(<DGroupNetwork groups={groups} />)
    fireEvent.click(screen.getByRole("button", { name: "View details for Parent" }))
    expect(screen.getByRole("link", { name: "Open DGroup" }).getAttribute("href")).toBe("/small-groups/parent")
    const handle = screen.getByRole("button", { name: "Move Parent" })
    const card = handle.parentElement!.parentElement!
    const before = card.style.left
    fireEvent.keyDown(handle, { key: "ArrowRight" })
    expect(parseFloat(card.style.left)).toBe(parseFloat(before) + 10)
  })
})
