import "server-only"
import { db } from "@/lib/db"
import type { Prisma } from "@/app/generated/prisma/client"
import { SPOUSE_ROLES } from "@/lib/family-links"
import type { DGroupLeader } from "./leadership"
import {
  memberGroupStatusFor,
  resolveInitialLeadership,
  type MemberGroupStatus,
} from "@/lib/volunteers/leadership"

/** Resolve whole families, so a spouse need not already be on a group's roster. */
async function memberSpouses(memberIds: string[], client: Pick<Prisma.TransactionClient, "family"> = db): Promise<Map<string, DGroupLeader>> {
  const spouses = new Map<string, DGroupLeader>()
  if (!memberIds.length) return spouses
  const families = await client.family.findMany({
    where: { members: { some: { memberId: { in: memberIds }, role: { in: [...SPOUSE_ROLES] } } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      members: {
        where: { role: { in: [...SPOUSE_ROLES] } },
        select: { member: { select: { id: true, firstName: true, lastName: true } } },
      },
    },
  })
  for (const family of families) {
    // Guests, children, and ambiguous family records never imply leadership.
    if (family.members.length !== 2) continue
    const [a, b] = family.members.map((link) => link.member)
    if (!a || !b || a.id === b.id || spouses.has(a.id) || spouses.has(b.id)) continue
    spouses.set(a.id, b)
    spouses.set(b.id, a)
  }
  return spouses
}

/** One batched read for the set, used by the map and DGroup list. */
export async function withDGroupCoLeaders<T extends { groupType: string; leader: DGroupLeader }>(groups: T[], client: Pick<Prisma.TransactionClient, "family"> = db) {
  const spouses = await memberSpouses([...new Set(groups.filter((group) => group.groupType === "Couples").map((group) => group.leader.id))], client)
  return groups.map((group) => ({
    ...group,
    coLeader: group.groupType === "Couples" ? spouses.get(group.leader.id) ?? null : null,
  }))
}

/** Leadership on a member's profile includes their spouse's Couples DGroups. */
export async function getMemberLedDGroups(memberId: string) {
  const spouse = (await memberSpouses([memberId])).get(memberId)
  const groups = await db.smallGroup.findMany({
    where: {
      OR: [
        { leaderId: memberId },
        ...(spouse ? [{ groupType: "Couples" as const, leaderId: spouse.id }] : []),
      ],
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, groupType: true, _count: { select: { members: true } } },
  })
  return groups.map((group) => ({
    id: group.id,
    name: group.name,
    groupType: group.groupType,
    memberCount: group._count.members,
    coLeader: group.groupType === "Couples" ? spouse ?? null : null,
  }))
}

/** Resolve roster badges from current leadership without rewriting membership. */
export async function withDGroupMemberStatuses<T extends {
  id: string
  groupStatus: MemberGroupStatus | null
}>(members: T[]): Promise<(T & { groupStatus: MemberGroupStatus })[]> {
  if (!members.length) return []

  const memberIds = members.map((member) => member.id)
  const spouses = await memberSpouses(memberIds)
  const leaderIds = [...new Set([...memberIds, ...[...spouses.values()].map((spouse) => spouse.id)])]
  const groups = await db.smallGroup.findMany({
    where: { leaderId: { in: leaderIds } },
    select: { leaderId: true, groupType: true, status: true },
  })
  const groupsByLeader = new Map<string, typeof groups>()
  for (const group of groups) {
    const led = groupsByLeader.get(group.leaderId) ?? []
    led.push(group)
    groupsByLeader.set(group.leaderId, led)
  }

  return members.map((member) => {
    const spouse = spouses.get(member.id)
    const ledGroups = [
      ...(groupsByLeader.get(member.id) ?? []),
      ...(spouse ? (groupsByLeader.get(spouse.id) ?? []).filter((group) => group.groupType === "Couples") : []),
    ]
    const leadership = resolveInitialLeadership({ groupStatus: member.groupStatus, ledGroups })
    return { ...member, groupStatus: leadership ? memberGroupStatusFor(leadership) ?? "Member" : "Member" }
  })
}
