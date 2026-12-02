import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { revalidatePath } from "next/cache"
import { db } from "@/lib/db"
import { auth } from "@/lib/auth"
import { assignMemberToSmallGroup, searchDGroupsForMember } from "@/app/(dashboard)/members/matching-actions"

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE "Member", "Guest", "SmallGroup", "SmallGroupMemberRequest", "SmallGroupLog", "Event", "LifeStage", "User" RESTART IDENTITY CASCADE`
  await db.user.create({ data: { id: "profile-admin", username: "profile-admin", role: "SuperAdmin" } })
  vi.mocked(auth).mockResolvedValue({
    user: { id: "profile-admin", role: "SuperAdmin" },
  } as unknown as Awaited<ReturnType<typeof auth>>)
  vi.mocked(revalidatePath).mockClear()
})

afterAll(async () => { await db.$disconnect() })

async function seed() {
  const leader = await db.member.create({ data: { firstName: "Maria", lastName: "Santos", dateJoined: new Date(), language: [] } })
  const member = await db.member.create({ data: { firstName: "Ana", lastName: "Reyes", dateJoined: new Date(), language: [] } })
  const group = await db.smallGroup.create({ data: {
    name: "Eastwood Thursday", leaderId: leader.id, language: ["English"],
    locationCity: "Pasig", meetingFormat: "InPerson", scheduleDayOfWeek: 4,
    scheduleTimeStart: "19:00", scheduleTimeEnd: "20:30", memberLimit: 10,
  } })
  return { member, group, leader }
}

describe("Member profile DGroup search", () => {
  it("finds DGroups by group name or a leader's full name in either order", async () => {
    const { group } = await seed()
    for (const query of ["eastwood thursday", "  Maria   Santos  ", "santos maria"]) {
      const result = await searchDGroupsForMember(query)
      expect(result.success && result.data.map((row) => row.id)).toEqual([group.id])
    }
  })

  it("finds a DGroup by an existing member's full name or nickname", async () => {
    const { member, group } = await seed()
    await db.member.update({ where: { id: member.id }, data: { smallGroupId: group.id, nickname: "Annie" } })
    for (const query of ["Ana Reyes", "Reyes Ana", "Annie"]) {
      const result = await searchDGroupsForMember(query)
      expect(result.success && result.data.map((row) => row.id)).toEqual([group.id])
    }
    const result = await searchDGroupsForMember("Ana Reyes")
    expect(result.success && result.data[0]).toMatchObject({
      locationCity: "Pasig", meetingFormat: "InPerson", scheduleDayOfWeek: 4,
      scheduleTimeStart: "19:00", scheduleTimeEnd: "20:30", memberLimit: 10,
      leader: { firstName: "Maria", lastName: "Santos" }, _count: { members: 1 },
    })
  })

  it("requires name tokens to match the same person and excludes inactive groups", async () => {
    const { member, group } = await seed()
    await db.member.update({ where: { id: member.id }, data: { smallGroupId: group.id } })
    await db.member.create({ data: { firstName: "Ben", lastName: "Cruz", dateJoined: new Date(), language: [], smallGroupId: group.id } })
    expect(await searchDGroupsForMember("Ana Cruz")).toEqual({ success: true, data: [] })
    await db.smallGroup.update({ where: { id: group.id }, data: { status: "Inactive" } })
    expect(await searchDGroupsForMember("Eastwood")).toEqual({ success: true, data: [] })
  })

  it("validates queries and returns an empty list for no matches", async () => {
    await seed()
    for (const query of ["", " ", "a", "a".repeat(101)]) {
      expect((await searchDGroupsForMember(query)).success).toBe(false)
    }
    expect(await searchDGroupsForMember("Nobody Here")).toEqual({ success: true, data: [] })
  })

  it("bounds results without hiding full groups from review", async () => {
    const { leader } = await seed()
    await db.smallGroup.createMany({ data: Array.from({ length: 22 }, (_, i) => ({
      name: `Search group ${String(i).padStart(2, "0")}`, leaderId: leader.id, language: [], memberLimit: 0,
    })) })
    const result = await searchDGroupsForMember("Search group")
    expect(result.success && result.data).toHaveLength(20)
    expect(result.success && result.data[0].memberLimit).toBe(0)
  })
})

describe("Member profile DGroup placement", () => {
  it("immediately adds a member, records the acting admin, and refreshes profiles and rosters", async () => {
    const { member, group } = await seed()
    expect(await assignMemberToSmallGroup(member.id, group.id)).toEqual({ success: true, data: undefined })
    expect(await db.member.findUniqueOrThrow({ where: { id: member.id } })).toMatchObject({ smallGroupId: group.id, groupStatus: "Member" })
    expect(await db.smallGroupLog.findMany({ where: { memberId: member.id } })).toMatchObject([{
      action: "MemberAdded", smallGroupId: group.id, performedByUserId: "profile-admin",
    }])
    expect(revalidatePath).toHaveBeenCalledWith(`/members/${member.id}`)
    expect(revalidatePath).toHaveBeenCalledWith("/members")
    expect(revalidatePath).toHaveBeenCalledWith(`/small-groups/${group.id}`)
  })

  it("activates a pending group and clears an existing upward satellite declaration", async () => {
    const { member, group } = await seed()
    await db.member.update({ where: { id: member.id }, data: { upwardSatellite: "CCF Alabang" } })
    const led = await db.smallGroup.create({ data: { name: "Ana's group", leaderId: member.id, parentSatellite: "CCF Alabang", language: [] } })
    await db.smallGroup.update({ where: { id: group.id }, data: { status: "Pending" } })
    expect((await assignMemberToSmallGroup(member.id, group.id)).success).toBe(true)
    expect(await db.smallGroup.findUniqueOrThrow({ where: { id: group.id } })).toMatchObject({ status: "Active" })
    expect(await db.member.findUniqueOrThrow({ where: { id: member.id } })).toMatchObject({ upwardSatellite: null })
    expect(await db.smallGroup.findUniqueOrThrow({ where: { id: led.id } })).toMatchObject({ parentSatellite: null })
  })

  it("confirms the original event interest rather than creating a duplicate request", async () => {
    const { member, group } = await seed()
    const event = await db.event.create({ data: { name: "Sunday", type: "OneTime", startDate: new Date(), endDate: new Date() } })
    const interest = await db.smallGroupMemberRequest.create({ data: {
      memberId: member.id, origin: "RegistrationIntent", sourceEventId: event.id,
    } })
    expect((await assignMemberToSmallGroup(member.id, group.id)).success).toBe(true)
    expect(await db.smallGroupMemberRequest.count({ where: { memberId: member.id } })).toBe(1)
    expect(await db.smallGroupMemberRequest.findUniqueOrThrow({ where: { id: interest.id } })).toMatchObject({
      origin: "Assignment", status: "Confirmed", smallGroupId: group.id, sourceEventId: event.id,
    })
  })

  it("refuses an existing membership and duplicate confirmation without moving or logging again", async () => {
    const { member, group } = await seed()
    const other = await db.smallGroup.create({ data: { name: "Other", leaderId: group.leaderId, language: [] } })
    expect((await assignMemberToSmallGroup(member.id, group.id)).success).toBe(true)
    expect((await assignMemberToSmallGroup(member.id, group.id)).success).toBe(false)
    expect((await assignMemberToSmallGroup(member.id, other.id)).success).toBe(false)
    expect(await db.member.findUniqueOrThrow({ where: { id: member.id } })).toMatchObject({ smallGroupId: group.id })
    expect(await db.smallGroupLog.count({ where: { memberId: member.id } })).toBe(1)
  })

  it("refuses a group that became full or inactive after selection", async () => {
    const { member, group } = await seed()
    await db.smallGroup.update({ where: { id: group.id }, data: { memberLimit: 0 } })
    expect(await assignMemberToSmallGroup(member.id, group.id)).toMatchObject({ success: false, error: expect.stringContaining("member limit") })
    await db.smallGroup.update({ where: { id: group.id }, data: { memberLimit: null, status: "Inactive" } })
    expect((await assignMemberToSmallGroup(member.id, group.id)).success).toBe(false)
    expect(await db.member.findUniqueOrThrow({ where: { id: member.id } })).toMatchObject({ smallGroupId: null })
    expect(await db.smallGroupLog.count()).toBe(0)
  })

  it("refuses invalid or deleted targets", async () => {
    const { member, group } = await seed()
    for (const [memberId, groupId] of [["", group.id], [member.id, ""], ["missing", group.id], [member.id, "missing"]]) {
      expect((await assignMemberToSmallGroup(memberId, groupId)).success).toBe(false)
    }
    expect(await db.smallGroupLog.count()).toBe(0)
  })

  it("refuses a leader's own DGroup and downline", async () => {
    const { leader, group } = await seed()
    expect((await assignMemberToSmallGroup(leader.id, group.id)).success).toBe(false)
    const childLeader = await db.member.create({ data: { firstName: "Child", lastName: "Leader", dateJoined: new Date(), language: [] } })
    const child = await db.smallGroup.create({ data: { name: "Child", leaderId: childLeader.id, parentGroupId: group.id, language: [] } })
    expect(await assignMemberToSmallGroup(leader.id, child.id)).toMatchObject({ success: false, error: expect.stringContaining("downline") })
    expect(await db.member.findUniqueOrThrow({ where: { id: leader.id } })).toMatchObject({ smallGroupId: null })
  })

  it("does not overfill a group when two admins confirm its final place", async () => {
    const { member, group } = await seed()
    const second = await db.member.create({ data: { firstName: "Ben", lastName: "Cruz", dateJoined: new Date(), language: [] } })
    await db.smallGroup.update({ where: { id: group.id }, data: { memberLimit: 1 } })
    const results = await Promise.all([assignMemberToSmallGroup(member.id, group.id), assignMemberToSmallGroup(second.id, group.id)])
    expect(results.filter((result) => result.success)).toHaveLength(1)
    expect(await db.member.count({ where: { smallGroupId: group.id } })).toBe(1)
    expect(await db.smallGroupLog.count({ where: { smallGroupId: group.id } })).toBe(1)
  })

  it("does not place the same member into two groups on concurrent confirmation", async () => {
    const { member, group } = await seed()
    const second = await db.smallGroup.create({ data: { name: "Other", leaderId: group.leaderId, language: [] } })
    const results = await Promise.all([assignMemberToSmallGroup(member.id, group.id), assignMemberToSmallGroup(member.id, second.id)])
    expect(results.filter((result) => result.success)).toHaveLength(1)
    expect(await db.smallGroupLog.count({ where: { memberId: member.id } })).toBe(1)
  })
})

describe("Member profile DGroup permissions", () => {
  it("rejects anonymous, read-only, and Members-only callers", async () => {
    const { member, group } = await seed()
    for (const session of [null,
      { user: { role: "Staff", permissions: [{ feature: "SmallGroups", actions: ["Read"] }] } },
      { user: { role: "Staff", permissions: [{ feature: "Members", actions: ["Write"] }] } },
    ]) {
      vi.mocked(auth).mockResolvedValue(session as unknown as Awaited<ReturnType<typeof auth>>)
      expect(await searchDGroupsForMember("Eastwood")).toMatchObject({ success: false, error: "Unauthorized." })
      expect(await assignMemberToSmallGroup(member.id, group.id)).toMatchObject({ success: false, error: "Unauthorized." })
    }
    expect(await db.member.findUniqueOrThrow({ where: { id: member.id } })).toMatchObject({ smallGroupId: null })
    expect(await db.smallGroupLog.count()).toBe(0)
  })
})
