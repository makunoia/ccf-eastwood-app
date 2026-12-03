// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { DuplicateDGroupsClient } from "@/app/(dashboard)/small-groups/duplicates/duplicates-client"
import { mergeDGroupDuplicates, previewDGroupMerge } from "@/app/(dashboard)/small-groups/duplicates/actions"
import { TablePreferencesProvider } from "@/components/tables/table-preferences-provider"
import type { DuplicateDGroup, DuplicateDGroupSet, DGroupMergePreview } from "@/lib/small-groups/merge-duplicates"

vi.mock("@/app/(dashboard)/small-groups/duplicates/actions", () => ({ previewDGroupMerge: vi.fn(), mergeDGroupDuplicates: vi.fn() }))
vi.mock("@/lib/tables/actions", () => ({ saveTablePreference: vi.fn(), resetTablePreference: vi.fn() }))
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }))

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
})
beforeEach(() => { cleanup(); vi.clearAllMocks() })

function group(id: string): DuplicateDGroup {
  return {
    id, name: "Grace Group", leaderId: "leader", leader: { id: "leader", firstName: "Grace", lastName: "Santos" },
    status: "Active", groupType: "Regular", parentGroupId: null, parentGroup: null, parentSatellite: null,
    scheduleDayOfWeek: 0, scheduleTimeStart: "09:00", scheduleTimeEnd: "11:00", locationCity: "Pasig", meetingFormat: "InPerson",
    genderFocus: "Female", language: ["English"], ageRangeMin: null, ageRangeMax: null, memberLimit: null, lifeStages: [],
    createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
    _count: { members: 1, claimants: 0, childGroups: 0, memberRequests: 0, logs: 0, linkedBreakoutGroups: 0, confirmationSubmissions: 0 },
  }
}
const set: DuplicateDGroupSet = { key: "grace group", groups: [group("record-keep"), group("record-lose")] }
const preview: DGroupMergePreview = { fingerprint: "a".repeat(64), keeperId: "record-keep", duplicateIds: ["record-lose"], groups: set.groups, members: [], movingMembers: 1, mergedMemberCount: 2, requestsToCancel: 0, warnings: [], blockers: [] }

function mount() {
  render(<TablePreferencesProvider initial={{}}><DuplicateDGroupsClient sets={[set]} selectedKey={set.key} /></TablePreferencesProvider>)
}
function select() {
  fireEvent.click(screen.getByRole("button", { name: "Keep Grace Group (ord-keep)" }))
  fireEvent.click(screen.getByRole("checkbox", { name: "Merge Grace Group (ord-lose)" }))
}
async function waitForReview() {
  await screen.findByRole("heading", { name: "Review before merging" })
  await waitFor(() => expect((screen.getByRole("button", { name: "Preview merge" }) as HTMLButtonElement).disabled).toBe(false))
}

describe("admin DGroup duplicate review", () => {
  it("starts without any deletion selected and makes preview read-only", async () => {
    vi.mocked(previewDGroupMerge).mockResolvedValue({ success: true, data: preview })
    mount()
    expect((screen.getByRole("button", { name: "Preview merge" }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole("button", { name: "Confirm merge..." })).toBeNull()
    select()
    fireEvent.click(screen.getByRole("button", { name: "Preview merge" }))
    await waitForReview()
    expect(previewDGroupMerge).toHaveBeenCalledWith({ keeperId: "record-keep", duplicateIds: ["record-lose"] })
    expect(mergeDGroupDuplicates).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Confirm merge..." }))
    await screen.findByRole("alertdialog")
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(mergeDGroupDuplicates).not.toHaveBeenCalled()
    vi.mocked(mergeDGroupDuplicates).mockResolvedValue({ success: true, data: { keeperId: "record-keep" } })
    fireEvent.click(screen.getByRole("button", { name: "Confirm merge..." }))
    fireEvent.click(await screen.findByRole("button", { name: "Merge DGroups" }))
    await waitFor(() => expect(mergeDGroupDuplicates).toHaveBeenCalledWith({ keeperId: "record-keep", duplicateIds: ["record-lose"], fingerprint: "a".repeat(64) }))
  })

  it("clears a reviewed preview when the keeper changes", async () => {
    vi.mocked(previewDGroupMerge).mockResolvedValue({ success: true, data: preview })
    mount(); select()
    fireEvent.click(screen.getByRole("button", { name: "Preview merge" }))
    await waitForReview()
    fireEvent.click(screen.getByRole("button", { name: "Keep Grace Group (ord-lose)" }))
    expect(screen.queryByRole("heading", { name: "Review before merging" })).toBeNull()
    expect((screen.getByRole("button", { name: "Preview merge" }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("shows blockers and never enables confirmation", async () => {
    vi.mocked(previewDGroupMerge).mockResolvedValue({ success: true, data: { ...preview, blockers: ["The combined roster exceeds capacity."] } })
    mount(); select()
    fireEvent.click(screen.getByRole("button", { name: "Preview merge" }))
    await screen.findByText("The combined roster exceeds capacity.")
    expect((screen.getByRole("button", { name: "Confirm merge..." }) as HTMLButtonElement).disabled).toBe(true)
    expect(mergeDGroupDuplicates).not.toHaveBeenCalled()
  })

  it("requires a fresh preview after the server rejects stale data", async () => {
    vi.mocked(previewDGroupMerge).mockResolvedValue({ success: true, data: preview })
    vi.mocked(mergeDGroupDuplicates).mockResolvedValue({ success: false, error: "These DGroups changed since your preview." })
    mount(); select()
    fireEvent.click(screen.getByRole("button", { name: "Preview merge" }))
    await waitForReview()
    fireEvent.click(screen.getByRole("button", { name: "Confirm merge..." }))
    fireEvent.click(await screen.findByRole("button", { name: "Merge DGroups" }))
    await screen.findByRole("alert")
    expect(screen.queryByRole("button", { name: "Confirm merge..." })).toBeNull()
    expect(screen.getByText("These DGroups changed since your preview.")).toBeTruthy()
  })
})
