// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it } from "vitest"
import { MemberSmallGroups } from "@/app/(dashboard)/members/[id]/member-small-groups"

afterEach(cleanup)

it("shows a spouse's co-led DGroup under Leading without inventing membership", () => {
  render(<MemberSmallGroups memberOf={null} ledGroups={[{
    id: "couples", name: "Couples DGroup", groupType: "Couples", memberCount: 4,
    coLeader: { id: "partner", firstName: "Partner", lastName: "Cruz" },
  }]} />)
  expect(screen.getByText("Not a member of any group")).toBeTruthy()
  expect(screen.queryByText("Not leading any groups")).toBeNull()
  expect(screen.getByRole("link", { name: "Couples DGroup" }).getAttribute("href")).toBe("/small-groups/couples")
  expect(screen.getByText(/Leading with/)).toBeTruthy()
  expect(screen.getByRole("link", { name: "Partner Cruz" }).getAttribute("href")).toBe("/members/partner")
  expect(screen.getByText("4 members")).toBeTruthy()
})

it("keeps solo leadership readable when no spouse is linked", () => {
  render(<MemberSmallGroups memberOf={null} ledGroups={[{
    id: "solo", name: "Solo DGroup", groupType: "Couples", memberCount: 0,
  }]} />)
  expect(screen.getByRole("link", { name: "Solo DGroup" })).toBeTruthy()
  expect(screen.queryByText(/Leading with/)).toBeNull()
})
