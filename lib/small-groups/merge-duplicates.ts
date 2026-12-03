import "server-only"

import { createHash } from "node:crypto"
import type { Prisma } from "@/app/generated/prisma/client"
import type { DGroupMergeSelection } from "@/lib/validations/dgroup-duplicates"
import { mergeCreatesHierarchyCycle, normalizeDGroupName } from "./duplicates"
import { dGroupLeaders, type DGroupLeader } from "./leadership"
import { withDGroupCoLeaders } from "./leadership-server"

export class DGroupMergeError extends Error {}

export const duplicateDGroupSelect = {
  id: true, name: true, leaderId: true, status: true, groupType: true,
  leader: { select: { id: true, firstName: true, lastName: true } },
  parentGroupId: true, parentSatellite: true, parentGroup: { select: { name: true } },
  scheduleDayOfWeek: true, scheduleTimeStart: true, scheduleTimeEnd: true,
  locationCity: true, meetingFormat: true, genderFocus: true, language: true,
  ageRangeMin: true, ageRangeMax: true, memberLimit: true,
  lifeStages: { select: { id: true, name: true }, orderBy: { id: "asc" } },
  createdAt: true, updatedAt: true,
  _count: { select: { members: true, claimants: true, childGroups: true, memberRequests: true, logs: true, linkedBreakoutGroups: true, confirmationSubmissions: true } },
} satisfies Prisma.SmallGroupSelect

type CandidateRecord = Prisma.SmallGroupGetPayload<{ select: typeof duplicateDGroupSelect }>
export type DuplicateDGroup = Omit<CandidateRecord, "createdAt" | "updatedAt"> & { createdAt: string; updatedAt: string; coLeader?: DGroupLeader | null }
export type DuplicateDGroupSet = { key: string; groups: DuplicateDGroup[] }

export function serializeDuplicateDGroup(group: CandidateRecord & { coLeader?: DGroupLeader | null }): DuplicateDGroup {
  return { ...group, createdAt: group.createdAt.toISOString(), updatedAt: group.updatedAt.toISOString() }
}

export type DGroupMergePreview = {
  fingerprint: string
  keeperId: string
  duplicateIds: string[]
  groups: DuplicateDGroup[]
  members: { id: string; firstName: string; lastName: string; groupStatus: string | null; groupName: string; groupId: string }[]
  movingMembers: number
  mergedMemberCount: number
  requestsToCancel: number
  warnings: string[]
  blockers: string[]
}

/** Read exactly the same plan for preview and commit, inside a serializable transaction. */
export async function loadDGroupMergePlan(tx: Prisma.TransactionClient, selection: DGroupMergeSelection) {
  const { keeperId } = selection
  const duplicateIds = [...selection.duplicateIds].sort()
  const ids = [keeperId, ...duplicateIds]
  const [records, hierarchy, requests] = await Promise.all([
    tx.smallGroup.findMany({
      where: { id: { in: ids } }, orderBy: { id: "asc" },
      select: {
        ...duplicateDGroupSelect,
        members: { select: { id: true, firstName: true, lastName: true, groupStatus: true }, orderBy: { id: "asc" } },
        claimants: { select: { id: true }, orderBy: { id: "asc" } },
        linkedBreakoutGroups: { select: { id: true }, orderBy: { id: "asc" } },
      },
    }),
    tx.smallGroup.findMany({ select: { id: true, parentGroupId: true }, orderBy: { id: "asc" } }),
    tx.smallGroupMemberRequest.findMany({
      where: { OR: [{ smallGroupId: { in: ids } }, { fromGroupId: { in: duplicateIds } }] },
      include: { guest: { select: { memberId: true } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  ])
  const groups = await withDGroupCoLeaders(records, tx)
  const keeper = groups.find((g) => g.id === keeperId)
  if (!keeper || groups.length !== ids.length) throw new DGroupMergeError("A selected DGroup no longer exists. Refresh the duplicate list.")
  if (groups.some((g) => normalizeDGroupName(g.name) !== normalizeDGroupName(keeper.name))) {
    throw new DGroupMergeError("Only DGroups with the same name can be merged here. Refresh the duplicate list.")
  }

  const members = groups.flatMap((g) => g.members.map((m) => ({ ...m, groupName: g.name, groupId: g.id })))
  const memberIds = new Set(members.map((m) => m.id))
  const blockers: string[] = []
  if (dGroupLeaders(keeper).some((leader) => memberIds.has(leader.id))) blockers.push("A retained leader belongs to one of these groups. Correct their upward DGroup membership before merging.")
  if (keeper.memberLimit !== null && members.length > keeper.memberLimit) {
    blockers.push(`The combined roster has ${members.length} members, above the retained group's limit of ${keeper.memberLimit}. Increase its limit before merging.`)
  }
  if (mergeCreatesHierarchyCycle(hierarchy, keeperId, duplicateIds)) {
    blockers.push("This merge would create a circular parent-group relationship. Correct the hierarchy before merging.")
  }
  if (groups.some((g) => g.groupType !== keeper.groupType)) {
    blockers.push("Regular and Couples DGroups cannot be merged together. Correct the group types first if these are the same DGroup.")
  }

  // Keep one open request per person. Retain every cancelled row and its comments
  // as history; merging records must never implicitly approve a pending request.
  const cancelRequestIds: string[] = []
  const pending = requests.filter((r) => r.status === "Pending" && r.smallGroupId && ids.includes(r.smallGroupId))
    .sort((a, b) => Number(b.smallGroupId === keeperId) - Number(a.smallGroupId === keeperId) || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
  const seen = new Set<string>()
  for (const request of pending) {
    const memberId = request.memberId ?? request.guest?.memberId
    const key = memberId ? `m:${memberId}` : request.guestId ? `g:${request.guestId}` : `r:${request.id}`
    if ((memberId && memberIds.has(memberId)) || seen.has(key)) cancelRequestIds.push(request.id)
    else seen.add(key)
  }

  const warnings: string[] = []
  const leaderKey = (group: typeof keeper) => dGroupLeaders(group).map((leader) => leader.id).sort().join(",")
  if (groups.some((g) => leaderKey(g) !== leaderKey(keeper))) warnings.push("These records have different leaders. The retained group's leaders will lead the merged group; no person profiles are merged.")
  if (groups.some((g) => g.parentGroupId !== keeper.parentGroupId || g.parentSatellite !== keeper.parentSatellite)) warnings.push("Parent groups differ. The retained group's parent is kept; child groups of removed records move under it.")
  if (groups.some((g) => g.status !== keeper.status)) warnings.push(`Statuses differ. The merged group will be ${keeper.status.toLowerCase()}.`)
  if (cancelRequestIds.length) warnings.push(`${cancelRequestIds.length} redundant pending request(s) will be cancelled with an admin audit entry. Their history and comments remain; no pending membership is approved.`)

  const fingerprint = createHash("sha256").update(JSON.stringify({ keeperId, duplicateIds, groups, hierarchy, requests })).digest("hex")
  const preview: DGroupMergePreview = {
    fingerprint, keeperId, duplicateIds,
    groups: groups.map(({ members: _members, claimants: _claimants, linkedBreakoutGroups: _links, ...group }) => serializeDuplicateDGroup(group)),
    members, movingMembers: members.length - keeper.members.length, mergedMemberCount: members.length,
    requestsToCancel: cancelRequestIds.length, warnings, blockers,
  }
  return { preview, groups, keeper, requests, cancelRequestIds }
}

export async function applyDGroupMerge(
  tx: Prisma.TransactionClient, selection: DGroupMergeSelection, fingerprint: string, actorId: string,
): Promise<void> {
  const plan = await loadDGroupMergePlan(tx, selection)
  if (plan.preview.fingerprint !== fingerprint) throw new DGroupMergeError("These DGroups changed since your preview. Review the merge again before confirming.")
  if (plan.preview.blockers.length) throw new DGroupMergeError(plan.preview.blockers.join(" "))
  const { keeperId, duplicateIds } = plan.preview
  const duplicateWhere = { in: duplicateIds }

  await tx.member.updateMany({ where: { smallGroupId: duplicateWhere }, data: { smallGroupId: keeperId } })
  await tx.guest.updateMany({ where: { claimedSmallGroupId: duplicateWhere }, data: { claimedSmallGroupId: keeperId } })
  await tx.smallGroup.updateMany({ where: { parentGroupId: duplicateWhere }, data: { parentGroupId: keeperId } })
  await tx.smallGroupMemberRequest.updateMany({
    where: { smallGroupId: duplicateWhere, status: "Pending" }, data: { capacityOverrideApprovedAt: null },
  })
  await tx.smallGroupMemberRequest.updateMany({ where: { smallGroupId: duplicateWhere }, data: { smallGroupId: keeperId } })
  await tx.smallGroupMemberRequest.updateMany({ where: { fromGroupId: duplicateWhere }, data: { fromGroupId: keeperId } })
  for (const request of plan.requests.filter((r) => plan.cancelRequestIds.includes(r.id))) {
    const reason = "Redundant pending request cancelled by admin during duplicate DGroup merge; original request retained for history."
    await tx.smallGroupMemberRequest.update({ where: { id: request.id }, data: {
      status: "Rejected", resolvedAt: new Date(), capacityOverrideApprovedAt: null,
      notes: [request.notes, reason].filter(Boolean).join("\n"),
    } })
    await tx.smallGroupLog.create({ data: {
      smallGroupId: keeperId, action: "TempAssignmentRejected", memberId: request.memberId,
      guestId: request.guestId, performedByUserId: actorId, description: `${reason} Request: ${request.id}`,
    } })
  }
  await tx.breakoutGroup.updateMany({ where: { linkedSmallGroupId: duplicateWhere }, data: { linkedSmallGroupId: keeperId } })
  await tx.confirmationSubmission.updateMany({ where: { smallGroupId: duplicateWhere }, data: { smallGroupId: keeperId } })
  // The original descriptions, actors, timestamps and raw transfer ids remain
  // untouched. Only the container changes, before a cascading delete can run.
  await tx.smallGroupLog.updateMany({ where: { smallGroupId: duplicateWhere }, data: { smallGroupId: keeperId } })
  const removed = plan.groups.filter((g) => duplicateIds.includes(g.id))
  await tx.smallGroupLog.create({ data: {
    smallGroupId: keeperId, action: "GroupUpdated", performedByUserId: actorId,
    description: `Duplicate DGroups merged into "${plan.keeper.name}" (${keeperId}). Retained settings and confirmation link. Moved ${plan.preview.movingMembers} members. Removed records and original settings: ${JSON.stringify(removed.map(({ members, claimants: _claimants, linkedBreakoutGroups: _links, ...group }) => ({ ...group, memberIds: members.map((m) => m.id) })))}`,
  } })
  await tx.smallGroup.deleteMany({ where: { id: duplicateWhere } })
}
