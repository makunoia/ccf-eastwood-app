/** Client-safe leadership identity. Couples share leadership, not membership. */
export type DGroupLeader = { id: string; firstName: string; lastName: string }

type LedGroup = {
  groupType: string
  leader: DGroupLeader
  coLeader?: DGroupLeader | null
}

export function dGroupLeaders(group: LedGroup): DGroupLeader[] {
  return group.groupType === "Couples" && group.coLeader && group.coLeader.id !== group.leader.id
    ? [group.leader, group.coLeader]
    : [group.leader]
}

export function isDGroupLeader(group: LedGroup, memberId: string): boolean {
  return dGroupLeaders(group).some((leader) => leader.id === memberId)
}
