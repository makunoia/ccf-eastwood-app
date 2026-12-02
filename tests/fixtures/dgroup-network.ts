import type { NetworkGroup, NetworkPerson } from "@/lib/small-groups/network"

/** Same shape as the reported failure: many groups per leader, mostly separate roots. */
export function disconnectedDGroupNetwork(): NetworkGroup[] {
  const leaders: NetworkPerson[] = Array.from({ length: 78 }, (_, index) => ({
    id: `independent-leader-${index}`, firstName: `Alexandria ${index}`, lastName: "Longfamilyname",
  }))
  return Array.from({ length: 516 }, (_, index) => ({
    id: `independent-group-${index}`, name: `DGroup ${index}`, groupType: "Regular", status: "Active",
    parentGroupId: null, parentSatellite: null, leader: leaders[index % leaders.length],
    members: index < 83 ? [{ id: `independent-member-${index}`, firstName: `Christopher ${index}`, lastName: "Anotherfamilyname" }] : [],
  }))
}
