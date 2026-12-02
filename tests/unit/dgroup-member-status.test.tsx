// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { SmallGroupForm } from "@/app/(dashboard)/small-groups/small-group-form"
import type { SmallGroupRow } from "@/app/(dashboard)/small-groups/columns"

vi.mock("@/app/(dashboard)/small-groups/actions", () => ({
  createSmallGroup: vi.fn(), updateSmallGroup: vi.fn(), deleteSmallGroup: vi.fn(),
  addMemberToGroup: vi.fn(), addCoupleToGroup: vi.fn(), getSpouseForMember: vi.fn(),
  removeMemberFromGroup: vi.fn(), assignGuestToGroupTemporarily: vi.fn(),
  assignMemberTransferTemporarily: vi.fn(), cancelTempAssignment: vi.fn(),
}))
vi.mock("@/app/(dashboard)/guests/actions", () => ({ searchGuests: vi.fn(), promoteGuestToMember: vi.fn() }))

afterEach(cleanup)

const group: SmallGroupRow = {
  id: "home", name: "Home DGroup", status: "Active", groupType: "Regular",
  leaderName: "Mentor Cruz", leaderId: "mentor", leaderFirstName: "Mentor", leaderLastName: "Cruz",
  leaderEmail: null, leaderPhone: null, parentGroupId: null, parentGroupName: null, parentSatellite: null,
  memberCount: 4, tempMemberCount: 0, lifeStages: [], language: [], genderFocus: null,
  ageRangeMin: null, ageRangeMax: null, meetingFormat: null, locationCity: null, memberLimit: null,
  scheduleDayOfWeek: null, scheduleTimeStart: null, scheduleTimeEnd: null,
}

it("shows read-only status badges on the Members tab, including legacy members without a stored status", async () => {
  render(<SmallGroupForm members={[]} smallGroups={[]} lifeStages={[]} group={group} groupMembers={[
    { id: "ordinary", firstName: "Ordinary", lastName: "Cruz", groupStatus: "Member", spouseId: null },
    { id: "timothy", firstName: "Aspiring", lastName: "Cruz", groupStatus: "Timothy", spouseId: null },
    { id: "leader", firstName: "Leading", lastName: "Cruz", groupStatus: "Leader", spouseId: null },
    { id: "legacy", firstName: "Legacy", lastName: "Cruz", groupStatus: null, spouseId: null },
  ]} />)
  fireEvent.mouseDown(screen.getByRole("tab", { name: /Members/ }), { button: 0, ctrlKey: false })
  const panel = await screen.findByRole("tabpanel", { name: /Members/ })
  expect(within(panel).queryByRole("combobox")).toBeNull()
  for (const [name, status] of [
    ["Ordinary Cruz", "Member"], ["Aspiring Cruz", "Timothy"],
    ["Leading Cruz", "Leader"], ["Legacy Cruz", "Member"],
  ]) {
    const row = within(panel).getByRole("link", { name }).parentElement!.parentElement!
    const badge = within(row).getByText(status)
    expect(badge.getAttribute("data-slot")).toBe("badge")
    expect(badge.closest("button")).toBeNull()
    expect(within(row).getByRole("link", { name }).getAttribute("href")).toMatch(/^\/members\//)
  }
})
