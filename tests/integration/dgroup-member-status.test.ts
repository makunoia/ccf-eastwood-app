import { afterAll, beforeEach, describe, expect, it } from "vitest"
import { db } from "@/lib/db"
import SmallGroupDetailPage from "@/app/(dashboard)/small-groups/[id]/page"
import { withDGroupMemberStatuses } from "@/lib/small-groups/leadership-server"
import type { MemberGroupStatus } from "@/app/generated/prisma/client"

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE "Family", "FamilyMember", "Member", "Guest", "SmallGroup" RESTART IDENTITY CASCADE`
})
afterAll(async () => { await db.$disconnect() })

async function member(firstName: string, groupStatus: MemberGroupStatus | null = null, smallGroupId?: string) {
  return db.member.create({ data: { firstName, lastName: "Cruz", dateJoined: new Date(), language: [], groupStatus, smallGroupId } })
}

async function roster(groupId: string) {
  const page = await SmallGroupDetailPage({ params: Promise.resolve({ id: groupId }) })
  const members = page.props.groupMembers as { id: string; groupStatus: MemberGroupStatus }[]
  return members.map(({ id, groupStatus }) => ({ id, groupStatus }))
}

describe("DGroup Members tab status", () => {
  it("uses live leadership on the page instead of stale member statuses, without changing stored records", async () => {
    const mentor = await member("Mentor")
    const home = await db.smallGroup.create({ data: { name: "Home", leaderId: mentor.id } })
    const ordinary = await member("Ordinary", "Member", home.id)
    const legacy = await member("Legacy", null, home.id)
    const active = await member("Active", "Member", home.id)
    const promoted = await member("Promoted", "Timothy", home.id)
    const pending = await member("Pending", "Member", home.id)
    const declared = await member("Declared", "Timothy", home.id)
    const knownLeader = await member("Known", "Leader", home.id)
    await db.smallGroup.createMany({ data: [
      { name: "Active group", leaderId: active.id, status: "Active" },
      { name: "Promoted group", leaderId: promoted.id, status: "Active" },
      { name: "Intended group", leaderId: pending.id, status: "Pending" },
    ] })

    expect(await roster(home.id)).toEqual(expect.arrayContaining([
      { id: ordinary.id, groupStatus: "Member" },
      { id: legacy.id, groupStatus: "Member" },
      { id: active.id, groupStatus: "Leader" },
      { id: promoted.id, groupStatus: "Leader" },
      { id: pending.id, groupStatus: "Timothy" },
      { id: declared.id, groupStatus: "Timothy" },
      { id: knownLeader.id, groupStatus: "Leader" },
    ]))
    expect(await db.member.findUnique({ where: { id: promoted.id } })).toMatchObject({
      smallGroupId: home.id, groupStatus: "Timothy",
    })
    expect(await db.member.findUnique({ where: { id: active.id } })).toMatchObject({
      smallGroupId: home.id, groupStatus: "Member",
    })
  })

  it("reflects group activation, reassignment, and removal on the next page read", async () => {
    const mentor = await member("Mentor")
    const home = await db.smallGroup.create({ data: { name: "Home", leaderId: mentor.id } })
    const subject = await member("Subject", "Member", home.id)
    const intended = await db.smallGroup.create({ data: { name: "Intended", leaderId: subject.id, status: "Pending" } })
    expect(await roster(home.id)).toContainEqual({ id: subject.id, groupStatus: "Timothy" })
    await db.smallGroup.update({ where: { id: intended.id }, data: { status: "Active" } })
    expect(await roster(home.id)).toContainEqual({ id: subject.id, groupStatus: "Leader" })
    await db.smallGroup.update({ where: { id: intended.id }, data: { leaderId: mentor.id } })
    expect(await roster(home.id)).toContainEqual({ id: subject.id, groupStatus: "Member" })
    await db.smallGroup.delete({ where: { id: intended.id } })
    expect(await roster(home.id)).toContainEqual({ id: subject.id, groupStatus: "Member" })
  })

  it("recognizes a Couples co-leader even when their spouse belongs to another roster", async () => {
    const mentor = await member("Mentor")
    const home = await db.smallGroup.create({ data: { name: "Home", leaderId: mentor.id } })
    const wife = await member("Wife", "Member", home.id)
    const husband = await member("Husband")
    const child = await member("Child", "Member", home.id)
    const family = await db.family.create({ data: { name: "Family", members: { create: [
      { memberId: husband.id, role: "FatherHusband" },
      { memberId: wife.id, role: "MotherWife" },
      { memberId: child.id, role: "Child" },
    ] } } })
    const shared = await db.smallGroup.create({ data: { name: "Shared", leaderId: husband.id, groupType: "Couples" } })
    expect(await roster(home.id)).toEqual(expect.arrayContaining([
      { id: wife.id, groupStatus: "Leader" },
      { id: child.id, groupStatus: "Member" },
    ]))
    await db.smallGroup.update({ where: { id: shared.id }, data: { status: "Pending" } })
    expect(await roster(home.id)).toContainEqual({ id: wife.id, groupStatus: "Timothy" })
    await db.smallGroup.update({ where: { id: shared.id }, data: { status: "Active", groupType: "Regular" } })
    expect(await roster(home.id)).toContainEqual({ id: wife.id, groupStatus: "Member" })
    await db.smallGroup.update({ where: { id: shared.id }, data: { groupType: "Couples" } })
    await db.familyMember.deleteMany({ where: { familyId: family.id, memberId: wife.id } })
    expect(await roster(home.id)).toContainEqual({ id: wife.id, groupStatus: "Member" })
  })

  it("handles an empty roster", async () => {
    expect(await withDGroupMemberStatuses([])).toEqual([])
  })
})
