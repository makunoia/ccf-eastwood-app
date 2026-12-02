// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AddMemberDGroupDialog } from "@/app/(dashboard)/members/[id]/add-member-dgroup-dialog"
import { MemberSmallGroups } from "@/app/(dashboard)/members/[id]/member-small-groups"
import { assignMemberToSmallGroup, searchDGroupsForMember, type MemberDGroupOption } from "@/app/(dashboard)/members/matching-actions"
import { toast } from "sonner"

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
vi.mock("@/app/(dashboard)/members/matching-actions", () => ({
  assignMemberToSmallGroup: vi.fn(), searchDGroupsForMember: vi.fn(),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function group(overrides: Partial<MemberDGroupOption> = {}): MemberDGroupOption {
  return {
    id: "group-1", name: "Thursday DGroup", groupType: "Regular", status: "Active",
    leaderId: "leader-1", leader: { firstName: "Maria", lastName: "Santos" },
    lifeStages: [{ name: "Young Adults" }], genderFocus: "Mixed", language: ["English"],
    ageRangeMin: 20, ageRangeMax: 35, locationCity: "Pasig", meetingFormat: "InPerson",
    memberLimit: 10, scheduleDayOfWeek: 4, scheduleTimeStart: "19:00", scheduleTimeEnd: "20:30",
    _count: { members: 3 }, ...overrides,
  }
}

function mount() {
  render(<MemberSmallGroups memberOf={null} ledGroups={[]} addToGroup={<AddMemberDGroupDialog memberId="member-1" memberName="Ana Reyes" />} />)
  fireEvent.click(screen.getByRole("button", { name: "Add to a DGroup" }))
  return screen.getByRole("dialog")
}

async function choose() {
  const dialog = mount()
  fireEvent.change(within(dialog).getByLabelText("Member or DGroup name"), { target: { value: "Maria Santos" } })
  fireEvent.click(await within(dialog).findByRole("button", { name: /Thursday DGroup/ }))
  return dialog
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(searchDGroupsForMember).mockResolvedValue({ success: true, data: [group()] })
  vi.mocked(assignMemberToSmallGroup).mockResolvedValue({ success: true, data: undefined })
})
afterEach(cleanup)

describe("Member profile manual DGroup dialog", () => {
  it("keeps the add action out of existing memberships and read-only empty states", () => {
    const action = <AddMemberDGroupDialog memberId="member-1" memberName="Ana Reyes" />
    const view = render(<MemberSmallGroups memberOf={{ id: "g", name: "Existing", groupStatus: "Member", groupType: "Regular" }} ledGroups={[]} addToGroup={action} />)
    expect(screen.queryByRole("button", { name: "Add to a DGroup" })).toBeNull()
    view.rerender(<MemberSmallGroups memberOf={null} ledGroups={[]} />)
    expect(screen.queryByRole("button", { name: "Add to a DGroup" })).toBeNull()
  })

  it("shows group details before any membership write, then confirms and refreshes", async () => {
    const dialog = await choose()
    expect(searchDGroupsForMember).toHaveBeenCalledWith("Maria Santos")
    for (const text of ["Thursday · 7:00 PM – 8:30 PM", "Pasig", "Young Adults", "English", "3 / 10"]) {
      expect(within(dialog).getByText(text)).toBeTruthy()
    }
    expect(assignMemberToSmallGroup).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm addition" }))
    await waitFor(() => expect(assignMemberToSmallGroup).toHaveBeenCalledWith("member-1", "group-1"))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(refresh).toHaveBeenCalledOnce()
    expect(toast.success).toHaveBeenCalledWith("Ana Reyes added to Thursday DGroup")
  })

  it("cancel leaves membership unchanged and reopening resets the dialog", async () => {
    const dialog = await choose()
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    expect(assignMemberToSmallGroup).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Add to a DGroup" }))
    expect((screen.getByLabelText("Member or DGroup name") as HTMLInputElement).value).toBe("")
    expect(screen.queryByRole("button", { name: "Confirm addition" })).toBeNull()
  })

  it("keeps details available after a failed confirmation and permits retry", async () => {
    vi.mocked(assignMemberToSmallGroup).mockResolvedValueOnce({ success: false, error: "This DGroup is no longer available." })
    const dialog = await choose()
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm addition" }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This DGroup is no longer available."))
    expect(within(dialog).getByRole("heading", { name: "Thursday DGroup" })).toBeTruthy()
    await waitFor(() => expect((within(dialog).getByRole("button", { name: "Confirm addition" }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm addition" }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
  })

  it("prevents duplicate confirmation and dismissal while saving", async () => {
    let finish!: (value: Awaited<ReturnType<typeof assignMemberToSmallGroup>>) => void
    vi.mocked(assignMemberToSmallGroup).mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const dialog = await choose()
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm addition" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Adding…" }))
    fireEvent.keyDown(dialog, { key: "Escape" })
    expect(assignMemberToSmallGroup).toHaveBeenCalledOnce()
    expect((within(dialog).getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole("dialog")).toBeTruthy()
    await act(async () => finish({ success: true, data: undefined }))
  })

  it.each([
    ["full", { memberLimit: 3 }, "This DGroup is full. Choose another DGroup."],
    ["self-led", { leaderId: "member-1" }, "A leader cannot join their own DGroup. Choose another DGroup."],
  ])("allows review but blocks confirmation for a %s group", async (_name, overrides, message) => {
    vi.mocked(searchDGroupsForMember).mockResolvedValue({ success: true, data: [group(overrides as Partial<MemberDGroupOption>)] })
    const dialog = await choose()
    expect(within(dialog).getByText(message as string)).toBeTruthy()
    expect((within(dialog).getByRole("button", { name: "Confirm addition" }) as HTMLButtonElement).disabled).toBe(true)
    expect(assignMemberToSmallGroup).not.toHaveBeenCalled()
  })

  it("handles an empty result and a search failure with a retry", async () => {
    vi.mocked(searchDGroupsForMember)
      .mockResolvedValueOnce({ success: true, data: [] })
      .mockResolvedValueOnce({ success: false, error: "Search unavailable" })
    const dialog = mount()
    const input = within(dialog).getByLabelText("Member or DGroup name")
    fireEvent.change(input, { target: { value: "Nobody" } })
    expect(await within(dialog).findByText(/No DGroups found/)).toBeTruthy()
    fireEvent.change(input, { target: { value: "Maria" } })
    expect(await within(dialog).findByRole("alert")).toBeTruthy()
    fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }))
    expect(await within(dialog).findByRole("button", { name: /Thursday DGroup/ })).toBeTruthy()
  })

  it("ignores late search responses and preserves results when adding trailing whitespace", async () => {
    let finishOld!: (value: Awaited<ReturnType<typeof searchDGroupsForMember>>) => void
    vi.mocked(searchDGroupsForMember).mockReturnValueOnce(new Promise((resolve) => { finishOld = resolve }))
    const dialog = mount()
    const input = within(dialog).getByLabelText("Member or DGroup name")
    fireEvent.change(input, { target: { value: "Old" } })
    await waitFor(() => expect(searchDGroupsForMember).toHaveBeenCalledWith("Old"))
    fireEvent.change(input, { target: { value: "Maria" } })
    expect(await within(dialog).findByRole("button", { name: /Thursday DGroup/ })).toBeTruthy()
    await act(async () => finishOld({ success: true, data: [group({ id: "old", name: "Old result" })] }))
    expect(within(dialog).queryByText("Old result")).toBeNull()
    fireEvent.change(input, { target: { value: "Maria " } })
    expect(within(dialog).getByRole("button", { name: /Thursday DGroup/ })).toBeTruthy()
  })
})
