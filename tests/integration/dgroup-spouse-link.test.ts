import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { db } from "@/lib/db"
import { auth } from "@/lib/auth"
import { findSpouse } from "@/lib/family-links"
import { linkDGroupSpouses } from "@/app/(dashboard)/small-groups/spouse-actions"
import { getMemberSpouseStates } from "@/lib/small-groups/spouse-state-server"
import { getMemberLedDGroups } from "@/lib/small-groups/leadership-server"
import SmallGroupDetailPage from "@/app/(dashboard)/small-groups/[id]/page"

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE "Family", "FamilyMember", "Member", "Guest", "SmallGroup" RESTART IDENTITY CASCADE`
  vi.mocked(auth).mockResolvedValue({ user: { role: "SuperAdmin" } } as unknown as Awaited<ReturnType<typeof auth>>)
})
afterAll(async () => { await db.$disconnect() })

async function member(firstName: string) {
  return db.member.create({ data: { firstName, lastName: "Cruz", dateJoined: new Date(), language: [] } })
}
async function seed() {
  const husband = await member("Husband")
  const wife = await member("Wife")
  const group = await db.smallGroup.create({ data: { name: "Couples", leaderId: husband.id, groupType: "Couples" } })
  const input = { groupId: group.id, memberId: husband.id, spouseId: wife.id, memberRole: "FatherHusband" as const, familyName: "Cruz Family" }
  return { husband, wife, group, input }
}

describe("link husband/wife from a Couples DGroup", () => {
  it("links the saved leader atomically, recognizes co-leadership, and never changes membership", async () => {
    const { husband, wife, group, input } = await seed()
    const result = await linkDGroupSpouses(input)
    expect(result.success).toBe(true)
    expect((await findSpouse(husband.id))?.memberId).toBe(wife.id)
    expect((await findSpouse(wife.id))?.memberId).toBe(husband.id)
    expect(await db.familyMember.findMany({ orderBy: { role: "asc" } })).toMatchObject([
      { memberId: husband.id, role: "FatherHusband" }, { memberId: wife.id, role: "MotherWife" },
    ])
    expect((await getMemberLedDGroups(wife.id)).map((g) => g.id)).toEqual([group.id])
    expect(await db.member.findMany()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: husband.id, smallGroupId: null }), expect.objectContaining({ id: wife.id, smallGroupId: null }),
    ]))
    const page = await SmallGroupDetailPage({ params: Promise.resolve({ id: group.id }) })
    expect(page.props.group.leaderSpouseState).toMatchObject({ canLink: false, spouse: { memberId: wife.id } })
    expect(await linkDGroupSpouses(input)).toEqual(result)
    expect(await db.family.count()).toBe(1)
    expect(await db.familyMember.count()).toBe(2)
  })

  it("links a roster member, uses their chosen wife role, and refreshes roster pairing", async () => {
    const { wife, group } = await seed()
    const partner = await member("Partner")
    await db.member.updateMany({ where: { id: { in: [wife.id, partner.id] } }, data: { smallGroupId: group.id, groupStatus: "Member" } })
    expect((await linkDGroupSpouses({ groupId: group.id, memberId: wife.id, spouseId: partner.id, memberRole: "MotherWife", familyName: "New Family" })).success).toBe(true)
    const page = await SmallGroupDetailPage({ params: Promise.resolve({ id: group.id }) })
    expect(page.props.groupMembers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: wife.id, spouseId: partner.id }), expect.objectContaining({ id: partner.id, spouseId: wife.id }),
    ]))
    expect(await db.familyMember.findFirst({ where: { memberId: partner.id } })).toMatchObject({ role: "FatherHusband" })
  })

  it("reuses an existing lone-parent family and preserves its name and children", async () => {
    const { husband, input } = await seed()
    const child = await member("Child")
    const family = await db.family.create({ data: { name: "Existing Household", members: { create: [
      { memberId: husband.id, role: "FatherHusband" }, { memberId: child.id, role: "Child" },
    ] } } })
    expect(await linkDGroupSpouses(input)).toEqual({ success: true, data: { familyId: family.id } })
    expect(await db.family.count()).toBe(1)
    expect(await db.family.findUnique({ where: { id: family.id } })).toMatchObject({ name: "Existing Household" })
    expect(await db.familyMember.findFirst({ where: { memberId: child.id } })).toMatchObject({ familyId: family.id, role: "Child" })
  })

  it("creates the couple's own family when the member is only a child in their parents' family", async () => {
    const { husband, input } = await seed()
    const parent = await member("Parent")
    const parents = await db.family.create({ data: { name: "Parents", members: { create: [
      { memberId: parent.id, role: "FatherHusband" }, { memberId: husband.id, role: "Child" },
    ] } } })
    expect((await linkDGroupSpouses(input)).success).toBe(true)
    expect(await db.family.count()).toBe(2)
    expect(await db.familyMember.findFirst({ where: { familyId: parents.id, memberId: husband.id } })).toMatchObject({ role: "Child" })
  })

  it("refuses to overwrite either person's existing member or guest spouse", async () => {
    const { husband, wife, input } = await seed()
    const other = await member("Other")
    await db.family.create({ data: { name: "Other Couple", members: { create: [
      { memberId: wife.id, role: "MotherWife" }, { memberId: other.id, role: "FatherHusband" },
    ] } } })
    const result = await linkDGroupSpouses(input)
    expect(result).toMatchObject({ success: false, error: expect.stringContaining("already has a husband/wife") })
    expect(await db.familyMember.count()).toBe(2)
    const guest = await db.guest.create({ data: { firstName: "Guest", lastName: "Spouse", language: [] } })
    await db.family.create({ data: { name: "Guest Spouse", members: { create: [
      { memberId: husband.id, role: "FatherHusband" }, { guestId: guest.id, role: "MotherWife" },
    ] } } })
    const states = await getMemberSpouseStates([husband.id, wife.id])
    expect(states.get(husband.id)).toMatchObject({ canLink: false, spouse: { guestId: guest.id } })
    expect(states.get(wife.id)).toMatchObject({ canLink: false, spouse: { memberId: other.id } })
  })

  it("does not merge separate lone-parent households", async () => {
    const { husband, wife, input } = await seed()
    for (const [personId, role] of [[husband.id, "FatherHusband"], [wife.id, "MotherWife"]] as const) {
      await db.family.create({ data: { name: role, members: { create: { memberId: personId, role } } } })
    }
    expect(await linkDGroupSpouses(input)).toMatchObject({ success: false, error: expect.stringContaining("separate Family records") })
    expect(await db.family.count()).toBe(2)
    expect(await db.familyMember.count()).toBe(2)
  })

  it("validates self-links, missing members, Regular groups, and unrelated subjects", async () => {
    const { husband, group, input } = await seed()
    expect((await linkDGroupSpouses({ ...input, spouseId: husband.id })).success).toBe(false)
    expect((await linkDGroupSpouses({ ...input, spouseId: "missing" })).success).toBe(false)
    const unrelated = await member("Unrelated")
    expect((await linkDGroupSpouses({ ...input, memberId: unrelated.id })).success).toBe(false)
    await db.smallGroup.update({ where: { id: group.id }, data: { groupType: "Regular" } })
    expect((await linkDGroupSpouses(input)).success).toBe(false)
    expect(await db.family.count()).toBe(0)
    expect(await db.familyMember.count()).toBe(0)
  })

  it("requires both Members and DGroups write permission", async () => {
    const { input } = await seed()
    for (const features of [[], ["Members"], ["SmallGroups"]]) {
      vi.mocked(auth).mockResolvedValue({ user: { role: "Staff", permissions: features.map((feature) => ({ feature, actions: ["Write"] })) } } as unknown as Awaited<ReturnType<typeof auth>>)
      expect((await linkDGroupSpouses(input)).success).toBe(false)
    }
    vi.mocked(auth).mockResolvedValue(null as unknown as Awaited<ReturnType<typeof auth>>)
    expect(await linkDGroupSpouses(input)).toMatchObject({ success: false, error: "Not authenticated." })
    expect(await db.family.count()).toBe(0)
  })

  it("allows only one relationship when two staff link different spouses at once", async () => {
    const { husband, input } = await seed()
    const second = await member("Second")
    const results = await Promise.all([linkDGroupSpouses(input), linkDGroupSpouses({ ...input, spouseId: second.id })])
    expect(results.filter((result) => result.success)).toHaveLength(1)
    expect(await db.family.count()).toBe(1)
    expect(await db.familyMember.count()).toBe(2)
    expect((await getMemberSpouseStates([husband.id])).get(husband.id)?.canLink).toBe(false)
  })
})
