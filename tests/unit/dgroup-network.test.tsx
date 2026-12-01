// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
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
    expect(screen.getByText("Spouse Person").closest("p")?.textContent).toContain("Leader Person & Spouse Person")
    const memberNode = screen.getAllByRole("link", { name: "Member Person" })[0].closest("li")!
    expect(within(memberNode).getByRole("link", { name: "Child" })).toBeTruthy()
    expect(screen.getByText("Reporting DGroups whose leaders are not on this roster")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Missing leader group" })).toBeTruthy()
  })

  it("opens matching paths for search and lets the user collapse them", () => {
    render(<DGroupNetwork groups={groups} />)
    fireEvent.change(screen.getByLabelText("Search groups or people"), { target: { value: "Child" } })
    expect(screen.getByRole("link", { name: "Child" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Collapse Parent" }))
    expect(screen.queryByRole("link", { name: "Child" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Expand Parent" }))
    expect(screen.getByRole("link", { name: "Child" })).toBeTruthy()
  })
})
