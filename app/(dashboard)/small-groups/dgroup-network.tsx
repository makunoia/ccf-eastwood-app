"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { Input } from "@/components/ui/input"

type Person = { id: string; firstName: string; lastName: string; groupStatus: string | null; spouseId: string | null }
type Group = {
  id: string; name: string; parentGroupId: string | null; parentSatellite: string | null
  groupType: "Regular" | "Couples"; status: string
  leader: { id: string; firstName: string; lastName: string }
  members: Person[]
}

const nameOf = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`

export function DGroupNetwork({ groups }: { groups: Group[] }) {
  const [search, setSearch] = useState("")
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const query = search.trim().toLocaleLowerCase()
  const { roots, children } = useMemo(() => {
    const ids = new Set(groups.map((g) => g.id))
    const children = new Map<string, Group[]>()
    const roots: Group[] = []
    for (const group of groups) {
      if (!group.parentGroupId || !ids.has(group.parentGroupId)) roots.push(group)
      else children.set(group.parentGroupId, [...(children.get(group.parentGroupId) ?? []), group])
    }
    // Keep malformed cycles visible instead of losing them from the network.
    const seen = new Set<string>()
    function visit(group: Group) {
      if (seen.has(group.id)) return
      seen.add(group.id)
      for (const child of children.get(group.id) ?? []) visit(child)
    }
    roots.forEach(visit)
    for (const group of groups) if (!seen.has(group.id)) { roots.push(group); visit(group) }
    return { roots, children }
  }, [groups])

  function matches(group: Group, visited = new Set<string>()): boolean {
    if (visited.has(group.id)) return false
    visited.add(group.id)
    return `${group.name} ${nameOf(group.leader)} ${group.members.map(nameOf).join(" ")}`.toLocaleLowerCase().includes(query)
      || (children.get(group.id) ?? []).some((child) => matches(child, new Set(visited)))
  }
  function toggle(id: string) {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }
  function renderGroup(group: Group, ancestors: Set<string>): React.ReactNode {
    if (ancestors.has(group.id) || (query && !matches(group))) return null
    const next = new Set(ancestors).add(group.id)
    const descendants = (children.get(group.id) ?? []).filter((child) => !next.has(child.id))
    const isOpen = expanded.has(group.id)
    const paired = new Set<string>()
    const leaderMember = group.members.find((m) => m.id === group.leader.id)
    const leaderSpouse = group.groupType === "Couples" && leaderMember?.spouseId
      ? group.members.find((m) => m.id === leaderMember.spouseId)
      : undefined
    const roster = group.members.filter((m) => m.id !== group.leader.id && m.id !== leaderSpouse?.id)
    const rosterIds = new Set(roster.map((member) => member.id))
    const leaderChildren = descendants.filter((child) => child.leader.id === group.leader.id || child.leader.id === leaderSpouse?.id)
    const unlinkedChildren = descendants.filter((child) => !rosterIds.has(child.leader.id) && !leaderChildren.includes(child))
    return (
      <li key={group.id} className="relative pl-5 before:absolute before:left-0 before:top-5 before:w-4 before:border-t before:border-border">
        <div className="flex max-w-xl items-start gap-2 rounded-lg border bg-card p-3">
          <button type="button" onClick={() => toggle(group.id)} aria-expanded={isOpen} aria-label={`${isOpen ? "Collapse" : "Expand"} ${group.name}`} className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded border text-sm hover:bg-muted">{isOpen ? "−" : "+"}</button>
          <div className="min-w-0 flex-1">
            <Link href={`/small-groups/${group.id}`} className="font-semibold underline decoration-dashed decoration-foreground/50 underline-offset-2 hover:decoration-foreground">{group.name}</Link>
            <p className="mt-0.5 text-sm text-muted-foreground">{group.groupType === "Couples" ? "Couples DGroup" : "Regular DGroup"} · {group.status}{group.parentSatellite ? ` · Reports to ${group.parentSatellite}` : ""}</p>
            <p className="mt-2 text-sm">Leader: <Link className="underline decoration-dashed underline-offset-2" href={`/members/${group.leader.id}`}>{nameOf(group.leader)}</Link>{leaderSpouse && <> &amp; <Link className="underline decoration-dashed underline-offset-2" href={`/members/${leaderSpouse.id}`}>{nameOf(leaderSpouse)}</Link> <span className="text-muted-foreground">(spouse)</span></>}</p>
          </div>
        </div>
        {isOpen && <div className="ml-3 border-l border-border pl-4">
          {leaderChildren.length > 0 && <ul className="space-y-3 py-2">{leaderChildren.map((child) => renderGroup(child, next))}</ul>}
          {roster.length > 0 && <ul className="space-y-2 py-2" aria-label={`Members of ${group.name}`}>
            {roster.map((member) => {
              if (paired.has(member.id)) return null
              const spouse = group.groupType === "Couples" ? roster.find((p) => p.id === member.spouseId) : undefined
              const ledGroups = descendants.filter((child) => child.leader.id === member.id || child.leader.id === spouse?.id)
              paired.add(member.id)
              if (spouse) paired.add(spouse.id)
              return <li key={member.id} className="relative pl-4 text-sm before:absolute before:-left-4 before:top-2.5 before:w-7 before:border-t before:border-border">
                <span className="relative rounded-md border bg-background px-2 py-1 inline-block">
                  <Link href={`/members/${member.id}`} className="underline decoration-dashed underline-offset-2">{nameOf(member)}</Link>
                  {spouse && <> &amp; <Link href={`/members/${spouse.id}`} className="underline decoration-dashed underline-offset-2">{nameOf(spouse)}</Link></>}
                  {member.groupStatus && member.groupStatus !== "Member" && <span className="ml-2 text-xs text-muted-foreground">{member.groupStatus}</span>}
                  {spouse?.groupStatus && spouse.groupStatus !== "Member" && <span className="ml-2 text-xs text-muted-foreground">{nameOf(spouse)}: {spouse.groupStatus}</span>}
                </span>
                {ledGroups.length > 0 && <ul className="ml-3 space-y-3 border-l border-border py-2">{ledGroups.map((child) => renderGroup(child, next))}</ul>}
              </li>
            })}
          </ul>}
          {unlinkedChildren.length > 0 && <><p className="pt-2 text-xs text-muted-foreground">Reporting DGroups whose leaders are not on this roster</p><ul className="space-y-3 py-2">{unlinkedChildren.map((child) => renderGroup(child, next))}</ul></>}
          {roster.length === 0 && descendants.length === 0 && <p className="py-2 text-sm text-muted-foreground">No members or reporting DGroups yet.</p>}
        </div>}
      </li>
    )
  }
  const visibleRoots = roots.filter((root) => !query || matches(root))
  return <section aria-label="DGroup network" className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className="font-semibold">DGroup network</h2><p className="text-sm text-muted-foreground">Explore reporting relationships and group rosters. Couples are shown together when both spouses belong to the group.</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" className="rounded-md border px-3 py-2 text-sm hover:bg-muted" onClick={() => setExpanded(new Set(groups.map((g) => g.id)))}>Expand all</button><button type="button" className="rounded-md border px-3 py-2 text-sm hover:bg-muted" onClick={() => setExpanded(new Set())}>Collapse all</button></div>
    </div>
    <label className="block max-w-sm text-sm font-medium">Search groups or people<Input className="mt-1" value={search} onChange={(event) => { const value = event.target.value; setSearch(value); setExpanded(value.trim() ? new Set(groups.map((group) => group.id)) : new Set()) }} placeholder="Search the network" /></label>
    <div className="overflow-x-auto rounded-lg border bg-muted/20 p-4 sm:p-6">
      {visibleRoots.length ? <ul className="min-w-[300px] space-y-4">{visibleRoots.map((group) => renderGroup(group, new Set()))}</ul> : <p className="text-sm text-muted-foreground">{groups.length ? "No groups or people match your search." : "No DGroups yet. Add a DGroup to start the network."}</p>}
    </div>
  </section>
}
