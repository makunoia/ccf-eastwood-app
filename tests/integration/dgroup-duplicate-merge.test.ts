import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"
import { db } from "@/lib/db"
import { auth } from "@/lib/auth"
import { getDuplicateDGroups, mergeDGroupDuplicates, previewDGroupMerge } from "@/app/(dashboard)/small-groups/duplicates/actions"

const actorId = "duplicate-merge-admin"
const session = { user: { id: actorId, role: "SuperAdmin", permissions: [], eventAccess: [] } } as unknown as Session
const mockAuth = vi.mocked(auth as unknown as () => Promise<Session | null>)

beforeEach(async () => {
  // Vitest pins DATABASE_URL to the isolated local ccf_test database.
  await db.$executeRaw`TRUNCATE "Member", "Guest", "SmallGroup", "Event", "User" RESTART IDENTITY CASCADE`
  await db.user.create({ data: { id: actorId, username: actorId, role: "SuperAdmin" } })
  mockAuth.mockResolvedValue(session)
})
afterAll(() => { mockAuth.mockResolvedValue({ ...session, user: { ...session.user, id: undefined } } as unknown as Session) })

async function pair() {
  const leader = await db.member.create({ data: { firstName: "Grace", lastName: "Santos", dateJoined: new Date(), language: [] } })
  const keeper = await db.smallGroup.create({ data: { name: "Sunday Group", leaderId: leader.id, language: ["English"], leaderConfirmationToken: "keep-link", locationCity: "Pasig" } })
  const duplicate = await db.smallGroup.create({ data: { name: " sunday  group ", leaderId: leader.id, language: ["Tagalog"], leaderConfirmationToken: "old-link", locationCity: "Quezon City" } })
  return { leader, keeper, duplicate, selection: { keeperId: keeper.id, duplicateIds: [duplicate.id] } }
}

async function reviewed(selection: { keeperId: string; duplicateIds: string[] }) {
  const result = await previewDGroupMerge(selection)
  expect(result.success).toBe(true)
  if (!result.success) throw new Error(result.error)
  return { ...selection, fingerprint: result.data.fingerprint }
}

describe("DGroup duplicate merge", () => {
  it("finds duplicate-name sets and previews without changing anything or leaking tokens", async () => {
    const { keeper, duplicate, selection } = await pair()
    const result = await getDuplicateDGroups()
    expect(result.success && result.data.map((set) => set.groups.map((g) => g.id))).toEqual([[keeper.id, duplicate.id]])
    const preview = await previewDGroupMerge(selection)
    expect(preview.success).toBe(true)
    expect(JSON.stringify(preview)).not.toContain("keep-link")
    expect(JSON.stringify(preview)).not.toContain("old-link")
    expect(await db.smallGroup.count()).toBe(2)
    expect(await db.smallGroupLog.count()).toBe(0)
  })

  it("preserves members, statuses, guest claims, all group links, request comments and audit provenance", async () => {
    const { leader, keeper, duplicate, selection } = await pair()
    const member = await db.member.create({ data: { firstName: "Ana", lastName: "Cruz", dateJoined: new Date(), language: [], smallGroupId: duplicate.id, groupStatus: "Timothy" } })
    const guest = await db.guest.create({ data: { firstName: "Jane", lastName: "Doe", language: [], claimedSmallGroupId: duplicate.id } })
    const child = await db.smallGroup.create({ data: { name: "Child", leaderId: leader.id, language: [], parentGroupId: duplicate.id } })
    const survivor = await db.smallGroupMemberRequest.create({ data: { smallGroupId: keeper.id, guestId: guest.id } })
    const redundant = await db.smallGroupMemberRequest.create({ data: { smallGroupId: duplicate.id, guestId: guest.id, notes: "Original note", capacityOverrideApprovedAt: new Date() } })
    const comment = await db.catchMechComment.create({ data: { requestId: redundant.id, authorId: actorId, text: "Do not lose this" } })
    const transfer = await db.smallGroupMemberRequest.create({ data: { smallGroupId: child.id, memberId: member.id, fromGroupId: duplicate.id } })
    const oldLog = await db.smallGroupLog.create({ data: { smallGroupId: duplicate.id, action: "MemberAdded", memberId: member.id, description: "Original audit", fromGroupId: duplicate.id, createdAt: new Date("2026-01-01T00:00:00Z") } })
    const submission = await db.confirmationSubmission.create({ data: { source: "SmallGroupLeader", smallGroupId: duplicate.id, createdGroupId: duplicate.id, submittedByName: "Grace", decisions: [{ originalGroupId: duplicate.id }] } })
    const event = await db.event.create({ data: { name: "Event", type: "OneTime", startDate: new Date(), endDate: new Date() } })
    const breakout = await db.breakoutGroup.create({ data: { eventId: event.id, name: "Table", language: [], linkedSmallGroupId: duplicate.id } })

    expect(await mergeDGroupDuplicates(await reviewed(selection))).toEqual({ success: true, data: { keeperId: keeper.id } })
    expect(await db.smallGroup.findUnique({ where: { id: duplicate.id } })).toBeNull()
    expect(await db.smallGroup.findUniqueOrThrow({ where: { id: keeper.id } })).toMatchObject({ leaderId: leader.id, language: ["English"], locationCity: "Pasig", leaderConfirmationToken: "keep-link" })
    expect(await db.member.findUniqueOrThrow({ where: { id: member.id } })).toMatchObject({ smallGroupId: keeper.id, groupStatus: "Timothy" })
    expect(await db.guest.findUniqueOrThrow({ where: { id: guest.id } })).toMatchObject({ claimedSmallGroupId: keeper.id, memberId: null })
    expect(await db.smallGroup.findUniqueOrThrow({ where: { id: child.id } })).toMatchObject({ parentGroupId: keeper.id })
    expect(await db.breakoutGroup.findUniqueOrThrow({ where: { id: breakout.id } })).toMatchObject({ linkedSmallGroupId: keeper.id })
    expect(await db.smallGroupMemberRequest.findUniqueOrThrow({ where: { id: survivor.id } })).toMatchObject({ status: "Pending" })
    expect(await db.smallGroupMemberRequest.findUniqueOrThrow({ where: { id: redundant.id } })).toMatchObject({ smallGroupId: keeper.id, status: "Rejected", capacityOverrideApprovedAt: null, notes: expect.stringContaining("Original note") })
    expect(await db.catchMechComment.findUniqueOrThrow({ where: { id: comment.id } })).toMatchObject({ text: "Do not lose this" })
    expect(await db.smallGroupMemberRequest.findUniqueOrThrow({ where: { id: transfer.id } })).toMatchObject({ smallGroupId: child.id, fromGroupId: keeper.id, status: "Pending" })
    expect(await db.smallGroupLog.findUniqueOrThrow({ where: { id: oldLog.id } })).toMatchObject({ smallGroupId: keeper.id, fromGroupId: duplicate.id, description: "Original audit", createdAt: oldLog.createdAt })
    expect(await db.confirmationSubmission.findUniqueOrThrow({ where: { id: submission.id } })).toMatchObject({ smallGroupId: keeper.id, createdGroupId: duplicate.id, decisions: [{ originalGroupId: duplicate.id }] })
    expect(await db.smallGroupLog.findFirst({ where: { action: "GroupUpdated", performedByUserId: actorId } })).toMatchObject({ smallGroupId: keeper.id, description: expect.stringContaining("Quezon City") })
  })

  it("does not touch unselected same-name records and merges several selected duplicates together", async () => {
    const { leader, selection } = await pair()
    const another = await db.smallGroup.create({ data: { name: "Sunday Group", leaderId: leader.id, language: [] } })
    const untouched = await db.smallGroup.create({ data: { name: "Sunday Group", leaderId: leader.id, language: [] } })
    const input = { ...selection, duplicateIds: [...selection.duplicateIds, another.id] }
    expect((await mergeDGroupDuplicates(await reviewed(input))).success).toBe(true)
    expect(await db.smallGroup.findUnique({ where: { id: untouched.id } })).not.toBeNull()
    expect(await db.smallGroup.count()).toBe(2)
  })

  it("clears target-specific capacity approval on moved requests and never approves them", async () => {
    const { keeper, duplicate, selection } = await pair()
    const guest = await db.guest.create({ data: { firstName: "New", lastName: "Guest", language: [] } })
    const request = await db.smallGroupMemberRequest.create({ data: { smallGroupId: duplicate.id, guestId: guest.id, capacityOverrideApprovedAt: new Date() } })
    expect((await mergeDGroupDuplicates(await reviewed(selection))).success).toBe(true)
    expect(await db.smallGroupMemberRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({ smallGroupId: keeper.id, status: "Pending", capacityOverrideApprovedAt: null })
    expect(await db.member.count()).toBe(1)
  })

  it("cancels redundant open requests across promoted guest/member identities without losing history", async () => {
    const { keeper, duplicate, selection } = await pair()
    const member = await db.member.create({ data: { firstName: "Joined", lastName: "Person", dateJoined: new Date(), language: [], smallGroupId: duplicate.id, groupStatus: "Member" } })
    const guest = await db.guest.create({ data: { firstName: "Joined", lastName: "Person", language: [], memberId: member.id } })
    await db.smallGroupMemberRequest.createMany({ data: [{ memberId: member.id, smallGroupId: keeper.id }, { guestId: guest.id, smallGroupId: duplicate.id }] })
    expect((await mergeDGroupDuplicates(await reviewed(selection))).success).toBe(true)
    expect(await db.smallGroupMemberRequest.count({ where: { status: "Pending" } })).toBe(0)
    expect(await db.smallGroupMemberRequest.count()).toBe(2)
  })

  it("rejects stale previews when either settings or memberships change, without partial writes", async () => {
    const { keeper, duplicate, selection } = await pair()
    const input = await reviewed(selection)
    await db.smallGroup.update({ where: { id: duplicate.id }, data: { locationCity: "Manila" } })
    expect(await mergeDGroupDuplicates(input)).toMatchObject({ success: false, error: expect.stringContaining("changed since") })
    const next = await reviewed(selection)
    await db.member.create({ data: { firstName: "Late", lastName: "Arrival", dateJoined: new Date(), language: [], smallGroupId: duplicate.id } })
    expect(await mergeDGroupDuplicates(next)).toMatchObject({ success: false, error: expect.stringContaining("changed since") })
    expect(await db.member.count({ where: { smallGroupId: keeper.id } })).toBe(0)
    expect(await db.smallGroup.count()).toBe(2)
    expect(await db.smallGroupLog.count()).toBe(0)
  })

  it("blocks capacity, incompatible group types, self-membership and indirect hierarchy cycles", async () => {
    const { leader, keeper, duplicate, selection } = await pair()
    await db.smallGroup.update({ where: { id: keeper.id }, data: { memberLimit: 0, groupType: "Couples" } })
    await db.member.update({ where: { id: leader.id }, data: { smallGroupId: duplicate.id } })
    const middle = await db.smallGroup.create({ data: { name: "Middle", leaderId: leader.id, language: [], parentGroupId: duplicate.id } })
    await db.smallGroup.update({ where: { id: keeper.id }, data: { parentGroupId: middle.id } })
    const result = await previewDGroupMerge(selection)
    expect(result.success && result.data.blockers).toHaveLength(4)
    expect(await mergeDGroupDuplicates(await reviewed(selection))).toMatchObject({ success: false })
    expect(await db.smallGroup.count()).toBe(3)
    expect(await db.smallGroupLog.count()).toBe(0)
  })

  it("rejects unrelated names, missing ids, duplicate ids, and unreviewed input", async () => {
    const { keeper, duplicate, selection } = await pair()
    expect((await previewDGroupMerge({ keeperId: keeper.id, duplicateIds: ["missing"] })).success).toBe(false)
    expect((await previewDGroupMerge({ ...selection, duplicateIds: [duplicate.id, duplicate.id] })).success).toBe(false)
    expect((await mergeDGroupDuplicates(selection)).success).toBe(false)
    await db.smallGroup.update({ where: { id: duplicate.id }, data: { name: "Different" } })
    expect(await previewDGroupMerge(selection)).toMatchObject({ success: false, error: expect.stringContaining("same name") })
  })

  it("shows Couples co-leaders and prevents merging a co-leader into their own group", async () => {
    const { leader, keeper, duplicate, selection } = await pair()
    await db.smallGroup.updateMany({ where: { id: { in: [keeper.id, duplicate.id] } }, data: { groupType: "Couples" } })
    const spouse = await db.member.create({ data: { firstName: "Spouse", lastName: "Santos", dateJoined: new Date(), language: [], smallGroupId: duplicate.id } })
    await db.family.create({ data: { name: "Santos", members: { create: [
      { memberId: leader.id, role: "MotherWife" }, { memberId: spouse.id, role: "FatherHusband" },
    ] } } })
    const result = await previewDGroupMerge(selection)
    expect(result.success && result.data.groups.find((g) => g.id === keeper.id)?.coLeader?.id).toBe(spouse.id)
    expect(result.success && result.data.blockers).toEqual([expect.stringContaining("retained leader")])
    expect((await mergeDGroupDuplicates(await reviewed(selection))).success).toBe(false)
    expect(await db.smallGroup.count()).toBe(2)
  })

  it("allows exactly one concurrent merge and records a single merge audit", async () => {
    const { selection } = await pair()
    const input = await reviewed(selection)
    const results = await Promise.all([mergeDGroupDuplicates(input), mergeDGroupDuplicates(input)])
    expect(results.filter((r) => r.success)).toHaveLength(1)
    expect(await db.smallGroupLog.count({ where: { action: "GroupUpdated" } })).toBe(1)
    expect(await db.smallGroup.count()).toBe(1)
  })

  it.each([null, { ...session, user: { ...session.user, role: "Staff", permissions: [{ feature: "SmallGroups", actions: ["Read", "Write"] }] } }])("protects all callable endpoints from non-SuperAdmins", async (unauthorized) => {
    const { selection } = await pair()
    const input = await reviewed(selection)
    mockAuth.mockResolvedValue(unauthorized as Session | null)
    expect(await getDuplicateDGroups()).toEqual({ success: false, error: "Unauthorized" })
    expect(await previewDGroupMerge(selection)).toEqual({ success: false, error: "Unauthorized" })
    expect(await mergeDGroupDuplicates(input)).toEqual({ success: false, error: "Unauthorized" })
    expect(await db.smallGroup.count()).toBe(2)
  })
})
