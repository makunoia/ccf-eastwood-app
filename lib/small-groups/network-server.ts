import "server-only"
import { db } from "@/lib/db"
import { mapCouplesInRoster } from "@/lib/family-links"
import { withDGroupCoLeaders } from "./leadership-server"
import type { NetworkGroup } from "./network"

export async function getNetworkGroups(): Promise<NetworkGroup[]> {
  const groups = await db.smallGroup.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true, name: true, parentGroupId: true, parentSatellite: true, groupType: true, status: true,
      leader: { select: { id: true, firstName: true, lastName: true } },
      members: { orderBy: [{ lastName: "asc" }, { firstName: "asc" }], select: { id: true, firstName: true, lastName: true, groupStatus: true } },
    },
  })
  const [ledGroups, spousePairs] = await Promise.all([
    withDGroupCoLeaders(groups),
    mapCouplesInRoster([...new Set(groups.filter((group) => group.groupType === "Couples").flatMap((group) => group.members.map((member) => member.id)))]),
  ])
  return ledGroups.map((group) => ({
    ...group,
    members: group.members.map((member) => ({ ...member, spouseId: spousePairs.get(member.id) ?? null })),
  }))
}
