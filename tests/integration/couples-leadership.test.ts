import { afterAll, beforeEach, describe, expect, it } from "vitest"
import { db } from "@/lib/db"
import { getMemberLedDGroups, withDGroupCoLeaders } from "@/lib/small-groups/leadership-server"
import { getNetworkGroups } from "@/lib/small-groups/network-server"
import { buildNetworkGraph, connectedNetworkGroups } from "@/lib/small-groups/network"
import { dGroupFilterWhere, parseDGroupFilters } from "@/lib/small-groups/list-filters"

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE "Family", "FamilyMember", "Member", "Guest", "SmallGroup" RESTART IDENTITY CASCADE`
})
afterAll(async () => { await db.$disconnect() })

async function member(firstName: string) {
  return db.member.create({ data: { firstName, lastName: "Cruz", dateJoined: new Date(), language: [] } })
}

async function couple() {
  const husband = await member("Husband")
  const wife = await member("Wife")
  const family = await db.family.create({ data: {
    name: "Cruz Family",
    members: { create: [
      { memberId: husband.id, role: "FatherHusband" },
      { memberId: wife.id, role: "MotherWife" },
    ] },
  } })
  return { husband, wife, family }
}

async function group(leaderId: string, groupType: "Couples" | "Regular" = "Couples", name = "Couples DGroup") {
  return db.smallGroup.create({ data: { leaderId, groupType, name } })
}

describe("Couples DGroup leadership", () => {
  it("recognizes both leaders on their profiles and the map when neither is on the roster", async () => {
    const { husband, wife } = await couple()
    const couples = await group(husband.id)
    const attendee = await member("Attendee")
    await db.member.update({ where: { id: attendee.id }, data: { smallGroupId: couples.id } })

    for (const [subject, partner] of [[husband, wife], [wife, husband]]) {
      expect(await getMemberLedDGroups(subject.id)).toEqual([{
        id: couples.id, name: couples.name, groupType: "Couples", memberCount: 1,
        coLeader: { id: partner.id, firstName: partner.firstName, lastName: partner.lastName },
      }])
    }
    const network = await getNetworkGroups()
    expect(network[0].coLeader?.id).toBe(wife.id)
    const graph = buildNetworkGraph(network)
    expect(graph.personNodes.get(husband.id)).toBe(graph.personNodes.get(wife.id))
    const leaders = graph.nodes.find((node) => node.people.some((person) => person.id === wife.id))!
    expect(leaders.belongsTo).toEqual([])
    expect(leaders.leads.map((g) => g.id)).toEqual([couples.id])
    expect(graph.edges).toHaveLength(1)
    expect(graph.edges).toContainEqual(expect.objectContaining({ source: graph.personNodes.get(husband.id), target: graph.personNodes.get(attendee.id), groupId: couples.id, kind: "membership" }))
    const records = await db.member.findMany({ where: { id: { in: [husband.id, wife.id] } } })
    expect(records.every((m) => m.smallGroupId === null && m.groupStatus === null)).toBe(true)
  })

  it("shares only Couples leadership, combines directly led groups, and never duplicates them", async () => {
    const { husband, wife } = await couple()
    const sharedA = await group(husband.id, "Couples", "A Shared")
    const sharedB = await group(wife.id, "Couples", "B Shared")
    const husbands = await group(husband.id, "Regular", "C Husband")
    const wives = await group(wife.id, "Regular", "D Wife")
    expect((await getMemberLedDGroups(husband.id)).map((g) => g.id)).toEqual([sharedA.id, sharedB.id, husbands.id])
    expect((await getMemberLedDGroups(wife.id)).map((g) => g.id)).toEqual([sharedA.id, sharedB.id, wives.id])
    const network = await getNetworkGroups()
    expect(network.filter((g) => g.groupType === "Regular").every((g) => g.coLeader === null)).toBe(true)
    expect(connectedNetworkGroups(network)).toHaveLength(4)
    const graph = buildNetworkGraph(network)
    const husbandNode = graph.nodes.find((node) => node.id === graph.personNodes.get(husband.id))!
    const wifeNode = graph.nodes.find((node) => node.id === graph.personNodes.get(wife.id))!
    expect(husbandNode.id).toBe(wifeNode.id)
    expect(husbandNode.leads.map((g) => g.id)).toEqual([sharedA.id, sharedB.id, husbands.id, wives.id])
    expect(husbandNode.leads.find((g) => g.id === husbands.id)?.leader.id).toBe(husband.id)
    expect(husbandNode.leads.find((g) => g.id === wives.id)?.leader.id).toBe(wife.id)
    const enriched = await withDGroupCoLeaders(await db.smallGroup.findMany({ include: { leader: true } }))
    expect(enriched.find((g) => g.id === sharedA.id)?.coLeader?.id).toBe(wife.id)
  })

  it("keeps a DGroup connected through the co-leader's own upstream membership", async () => {
    const { husband, wife } = await couple()
    const upstreamLeader = await member("Upstream")
    const upstream = await group(upstreamLeader.id, "Regular", "Upstream DGroup")
    await db.member.update({ where: { id: wife.id }, data: { smallGroupId: upstream.id, groupStatus: "Member" } })
    const shared = await group(husband.id)
    const network = await getNetworkGroups()
    expect(connectedNetworkGroups(network).map((g) => g.id).sort()).toEqual([shared.id, upstream.id].sort())
    const graph = buildNetworkGraph(network)
    expect(graph.edges).toContainEqual(expect.objectContaining({ source: graph.personNodes.get(upstreamLeader.id), target: graph.personNodes.get(wife.id), groupId: upstream.id, kind: "membership" }))
    expect(graph.nodes.find((node) => node.people.length === 2)?.belongsTo[0].members.map((member) => member.id)).toEqual([wife.id])
  })

  it("finds the shared DGroup by either leader in the list filters and name search", async () => {
    const { husband, wife } = await couple()
    const shared = await group(husband.id)
    const regular = await group(husband.id, "Regular", "Individual DGroup")
    const leadership = await getNetworkGroups()
    const filtered = await db.smallGroup.findMany({ where: dGroupFilterWhere(parseDGroupFilters({ leader: wife.id }), leadership) })
    expect(filtered.map((g) => g.id)).toEqual([shared.id])
    const searched = await db.smallGroup.findMany({ where: dGroupFilterWhere(parseDGroupFilters({ search: "wife cruz" }), leadership) })
    expect(searched.map((g) => g.id)).toEqual([shared.id])
    const direct = await db.smallGroup.findMany({ where: dGroupFilterWhere(parseDGroupFilters({ leader: husband.id }), leadership) })
    expect(direct.map((g) => g.id).sort()).toEqual([shared.id, regular.id].sort())
  })

  it("picks up a family link added after a group exists and removes co-leadership when unlinked", async () => {
    const husband = await member("Husband")
    const wife = await member("Wife")
    const shared = await group(husband.id)
    expect(await getMemberLedDGroups(wife.id)).toEqual([])
    const family = await db.family.create({ data: { name: "Later", members: { create: [
      { memberId: husband.id, role: "FatherHusband" }, { memberId: wife.id, role: "MotherWife" },
    ] } } })
    expect((await getMemberLedDGroups(wife.id)).map((g) => g.id)).toEqual([shared.id])
    await db.familyMember.deleteMany({ where: { familyId: family.id, memberId: wife.id } })
    expect(await getMemberLedDGroups(wife.id)).toEqual([])
    expect((await getNetworkGroups())[0].coLeader).toBeNull()
  })

  it("recomputes co-leadership when the group type or saved leader changes", async () => {
    const { husband, wife } = await couple()
    const second = await couple()
    const shared = await group(husband.id)
    await db.smallGroup.update({ where: { id: shared.id }, data: { groupType: "Regular" } })
    expect(await getMemberLedDGroups(wife.id)).toEqual([])
    await db.smallGroup.update({ where: { id: shared.id }, data: { groupType: "Couples", leaderId: second.wife.id } })
    expect(await getMemberLedDGroups(husband.id)).toEqual([])
    expect((await getMemberLedDGroups(second.husband.id)).map((g) => g.id)).toEqual([shared.id])
    expect((await getNetworkGroups())[0].coLeader?.id).toBe(second.husband.id)
  })

  it("never treats a child or another member with the same surname as a co-leader", async () => {
    const { husband, wife, family } = await couple()
    const child = await member("Child")
    const unrelated = await member("Unrelated")
    await db.familyMember.create({ data: { familyId: family.id, memberId: child.id, role: "Child" } })
    // The leader is also a child in their parents' family.
    const parents = await db.family.create({ data: { name: "Parents", members: { create: [
      { memberId: child.id, role: "FatherHusband" }, { memberId: unrelated.id, role: "MotherWife" }, { memberId: husband.id, role: "Child" },
    ] } } })
    expect(parents.id).toBeTruthy()
    await group(husband.id)
    expect(await getMemberLedDGroups(child.id)).toEqual([])
    expect(await getMemberLedDGroups(unrelated.id)).toEqual([])
    expect((await getNetworkGroups())[0].coLeader?.id).toBe(wife.id)
  })

  it("keeps a sole leader when the spouse is a guest or the family is ambiguous", async () => {
    const leader = await member("Leader")
    const guest = await db.guest.create({ data: { firstName: "Guest", lastName: "Cruz", language: [] } })
    const family = await db.family.create({ data: { name: "Mixed", members: { create: [
      { memberId: leader.id, role: "FatherHusband" }, { guestId: guest.id, role: "MotherWife" },
    ] } } })
    await group(leader.id)
    expect((await getNetworkGroups())[0].coLeader).toBeNull()
    expect(await getMemberLedDGroups("missing-member")).toEqual([])
    await db.familyMember.deleteMany({ where: { familyId: family.id, guestId: guest.id } })
    const a = await member("A")
    const b = await member("B")
    await db.familyMember.createMany({ data: [
      { familyId: family.id, memberId: a.id, role: "MotherWife" },
      { familyId: family.id, memberId: b.id, role: "MotherWife" },
    ] })
    expect((await getNetworkGroups())[0].coLeader).toBeNull()
    expect(await getMemberLedDGroups(a.id)).toEqual([])
    expect(await getMemberLedDGroups(b.id)).toEqual([])
  })
})
