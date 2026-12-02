"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import type { Prisma } from "@/app/generated/prisma/client"
import { db } from "@/lib/db"
import { withSerializableRetry } from "@/lib/db/serializable-retry"
import { auth } from "@/lib/auth"
import { canWrite } from "@/lib/permissions"
import { advancePendingInterest, revalidateInterestEvents } from "@/lib/small-groups/advance-interest"
import { logMembershipMove } from "@/lib/small-groups/membership-log"
import { clearUpwardSatelliteOnConfirm } from "@/lib/small-groups/upward-satellite"
import { allTokensMatch, PERSON_NAME_FIELDS, personSearchWhere } from "@/lib/search/name-search"
import { matchSmallGroups, matchCouplesGroups, type CoupleMatchResult } from "@/lib/matching"
import type { MatchResult } from "@/lib/matching/types"

type ActionResult<T> =
  | { success: true; data: T }
  | { success: false; error: string }

const dGroupSearchSelect = {
  id: true,
  name: true,
  groupType: true,
  status: true,
  leaderId: true,
  leader: { select: { firstName: true, lastName: true } },
  lifeStages: { select: { name: true }, orderBy: { order: "asc" } },
  genderFocus: true,
  language: true,
  ageRangeMin: true,
  ageRangeMax: true,
  locationCity: true,
  meetingFormat: true,
  memberLimit: true,
  scheduleDayOfWeek: true,
  scheduleTimeStart: true,
  scheduleTimeEnd: true,
  _count: { select: { members: true } },
} satisfies Prisma.SmallGroupSelect

export type MemberDGroupOption = Prisma.SmallGroupGetPayload<{ select: typeof dGroupSearchSelect }>

/** Manual placement searches names without requiring a matching profile. */
export async function searchDGroupsForMember(
  query: string
): Promise<ActionResult<MemberDGroupOption[]>> {
  try {
    const session = await auth()
    if (!session?.user || !canWrite(session, "SmallGroups")) {
      return { success: false, error: "Unauthorized." }
    }
    const parsed = z.string().trim().min(2).max(100).safeParse(query)
    if (!parsed.success) return { success: false, error: "Enter between 2 and 100 characters." }

    const name = allTokensMatch<Prisma.SmallGroupWhereInput>(parsed.data, (token) => [
      { name: { contains: token, mode: "insensitive" } },
    ])!
    const person = personSearchWhere(parsed.data, { fields: PERSON_NAME_FIELDS }) as Prisma.MemberWhereInput
    const groups = await db.smallGroup.findMany({
      where: {
        status: { in: ["Active", "Pending"] },
        OR: [name, { leader: person }, { members: { some: person } }],
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 20,
      select: dGroupSearchSelect,
    })
    return { success: true, data: groups }
  } catch {
    return { success: false, error: "Failed to search DGroups. Please try again." }
  }
}

class MemberAssignmentError extends Error {}

export async function findSmallGroupMatchesForMember(
  memberId: string,
  options?: {
    scheduleSlot?: { dayOfWeek: number; timeStart: string; timeEnd: string } | null
  }
): Promise<ActionResult<MatchResult[]>> {
  try {
    const results = await matchSmallGroups(
      { memberId },
      {
        excludeCurrentGroup: true,
        limit: 10,
        candidateScheduleSlot: options?.scheduleSlot ?? undefined,
      }
    )
    return { success: true, data: results }
  } catch {
    return { success: false, error: "Failed to compute matches" }
  }
}

export async function findCouplesGroupMatchesForMember(
  memberId: string,
  spouseMemberId: string
): Promise<ActionResult<CoupleMatchResult[]>> {
  try {
    const results = await matchCouplesGroups(
      { memberIdA: memberId, memberIdB: spouseMemberId },
      { limit: 5 }
    )
    return { success: true, data: results }
  } catch {
    return { success: false, error: "Failed to compute couples matches" }
  }
}

export async function assignMemberToSmallGroup(
  memberId: string,
  groupId: string
): Promise<ActionResult<void>> {
  try {
    const session = await auth()
    if (!session?.user || !canWrite(session, "SmallGroups")) {
      return { success: false, error: "Unauthorized." }
    }
    const parsed = z.object({ memberId: z.string().trim().min(1), groupId: z.string().trim().min(1) })
      .safeParse({ memberId, groupId })
    if (!parsed.success) return { success: false, error: "Select a member and DGroup." }
    memberId = parsed.data.memberId
    groupId = parsed.data.groupId

    const interestEventId = await withSerializableRetry(async (tx) => {
      const group = await tx.smallGroup.findUnique({
        where: { id: groupId },
        select: {
          status: true, leaderId: true, parentGroupId: true, memberLimit: true,
          _count: { select: { members: true } },
        },
      })
      if (!group || group.status === "Inactive") throw new MemberAssignmentError("This DGroup is no longer available.")
      const member = await tx.member.findUnique({
        where: { id: memberId }, select: { smallGroupId: true, firstName: true, lastName: true },
      })
      if (!member) throw new MemberAssignmentError("Member not found.")
      if (member.smallGroupId) throw new MemberAssignmentError("This member has already joined a DGroup. Refresh their profile.")
      if (group.leaderId === memberId) throw new MemberAssignmentError("A leader cannot join their own DGroup.")

      // A leader cannot join their own downline, even when manually selected.
      const visited = new Set<string>([groupId])
      let parentId = group.parentGroupId
      while (parentId && !visited.has(parentId)) {
        visited.add(parentId)
        const parent = await tx.smallGroup.findUnique({
          where: { id: parentId }, select: { leaderId: true, parentGroupId: true },
        })
        if (parent?.leaderId === memberId) throw new MemberAssignmentError("A leader cannot join a DGroup in their own downline.")
        parentId = parent?.parentGroupId ?? null
      }
      if (group.memberLimit !== null && group._count.members >= group.memberLimit) {
        throw new MemberAssignmentError(`This DGroup has reached its member limit of ${group.memberLimit}.`)
      }
      const placed = await tx.member.updateMany({
        where: { id: memberId, smallGroupId: null },
        data: { smallGroupId: groupId, groupStatus: "Member" },
      })
      if (placed.count !== 1) throw new MemberAssignmentError("This member's DGroup details have changed. Refresh their profile.")
      if (group.status === "Pending") {
        await tx.smallGroup.update({ where: { id: groupId }, data: { status: "Active" } })
      }
      const interest = await advancePendingInterest(tx, {
        person: { memberId }, groupId, status: "Confirmed", actorId: session.user.id ?? null,
      })
      await clearUpwardSatelliteOnConfirm(tx, [memberId])
      await logMembershipMove(tx, {
        memberId, memberName: `${member.firstName} ${member.lastName}`,
        fromGroupId: null, toGroupId: groupId,
        actor: { userId: session.user.id ?? null },
        context: interest ? "from an event DGroup interest request" : undefined,
      })
      return interest?.sourceEventId
    })

    revalidatePath(`/members/${memberId}`)
    revalidatePath("/members")
    revalidatePath(`/small-groups/${groupId}`)
    revalidatePath("/small-groups")
    revalidateInterestEvents([interestEventId])

    return { success: true, data: undefined }
  } catch (error) {
    return { success: false, error: error instanceof MemberAssignmentError ? error.message : "Failed to assign member to group" }
  }
}
