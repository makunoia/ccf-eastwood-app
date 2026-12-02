// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { DGroupSpouseLink } from "@/app/(dashboard)/small-groups/dgroup-spouse-link"
import { linkDGroupSpouses } from "@/app/(dashboard)/small-groups/spouse-actions"
import { dGroupSpouseLinkSchema } from "@/lib/validations/spouse-link"

vi.mock("@/app/(dashboard)/small-groups/spouse-actions", () => ({ linkDGroupSpouses: vi.fn() }))
vi.mock("@/components/ui/person-combobox", () => ({ PersonCombobox: ({ id, options, value, onValueChange }: { id: string; options: { value: string; label: string }[]; value: string; onValueChange: (value: string) => void }) => <select id={id} value={value} onChange={(event) => onValueChange(event.target.value)}><option value="">Select member</option>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select> }))

afterEach(() => { cleanup(); vi.clearAllMocks() })
beforeEach(() => { Element.prototype.scrollIntoView = vi.fn() })
const subject = { id: "husband", firstName: "Husband", lastName: "Cruz" }
const wife = { id: "wife", firstName: "Wife", lastName: "Reyes" }
const props = { groupId: "group", member: subject, members: [subject, wife], state: { spouse: null, canLink: true }, canWrite: true }

it("requires a real partner, an explicit husband/wife role, and a family name", () => {
  const valid = { groupId: "g", memberId: "h", spouseId: "w", memberRole: "FatherHusband", familyName: "  Cruz Family  " }
  expect(dGroupSpouseLinkSchema.parse(valid).familyName).toBe("Cruz Family")
  for (const invalid of [{ spouseId: "h" }, { spouseId: "" }, { memberRole: "Child" }, { familyName: "  " }]) {
    expect(dGroupSpouseLinkSchema.safeParse({ ...valid, ...invalid }).success).toBe(false)
  }
})

it("opens an inline editor, omits the member themselves, and cancels without writing", () => {
  render(<DGroupSpouseLink {...props} isLeader />)
  fireEvent.click(screen.getByRole("button", { name: "Link husband/wife for Husband Cruz" }))
  expect(screen.getByRole("region", { name: "Link husband/wife for Husband Cruz" })).toBeTruthy()
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(screen.queryByRole("option", { name: "Husband Cruz" })).toBeNull()
  expect(screen.getByText(/Both will lead this Couples DGroup/)).toBeTruthy()
  expect(screen.getByRole("button", { name: "Save relationship" }).hasAttribute("disabled")).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  expect(screen.queryByRole("region")).toBeNull()
  expect(linkDGroupSpouses).not.toHaveBeenCalled()
})

it("shows the existing spouse outside the roster and hides linking for read-only staff", () => {
  const { rerender } = render(<DGroupSpouseLink {...props} state={{ canLink: false, spouse: { memberId: wife.id, guestId: null, firstName: wife.firstName, lastName: wife.lastName } }} />)
  expect(screen.getByRole("link", { name: "Wife Reyes" }).getAttribute("href")).toBe("/members/wife")
  expect(screen.queryByRole("button")).toBeNull()
  rerender(<DGroupSpouseLink {...props} canWrite={false} />)
  expect(screen.queryByRole("button")).toBeNull()
  expect(screen.getByText("No husband/wife on record.")).toBeTruthy()
})

it("keeps the editor open with a readable server error", async () => {
  vi.mocked(linkDGroupSpouses).mockResolvedValue({ success: false, error: "A spouse is already on record." })
  render(<DGroupSpouseLink {...props} />)
  fireEvent.click(screen.getByRole("button", { name: "Link husband/wife for Husband Cruz" }))
  fireEvent.change(screen.getByLabelText("Husband/wife"), { target: { value: "wife" } })
  fireEvent.keyDown(screen.getByLabelText("Husband's role"), { key: "Enter" })
  fireEvent.click(screen.getByRole("option", { name: /^Husband$/ }))
  fireEvent.click(screen.getByRole("button", { name: "Save relationship" }))
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("A spouse is already on record."))
  expect(linkDGroupSpouses).toHaveBeenCalledWith({ groupId: "group", memberId: "husband", spouseId: "wife", memberRole: "FatherHusband", familyName: "Cruz Family" })
  expect(screen.getByRole("region")).toBeTruthy()
})
