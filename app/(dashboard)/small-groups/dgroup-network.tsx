"use client"

import { useMemo, useRef, useState } from "react"
import Link from "next/link"
import { Input } from "@/components/ui/input"
import { IconGripVertical, IconMinus, IconPlus, IconRefresh, IconX } from "@tabler/icons-react"

type Person = { id: string; firstName: string; lastName: string; groupStatus: string | null; spouseId: string | null }
type Group = {
  id: string; name: string; parentGroupId: string | null; parentSatellite: string | null
  groupType: "Regular" | "Couples"; status: string
  leader: { id: string; firstName: string; lastName: string }
  members: Person[]
}
type TreeNode = { key: string; label: string; detail: string; group?: Group; people?: Person[]; children: TreeNode[] }
type PlacedNode = { node: TreeNode; x: number; y: number }
const nameOf = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`
const WIDTH = 220
const HEIGHT = 108
const X_GAP = 48
const Y_GAP = 72

/** Build only open branches, so a large network stays cheap until it is explored. */
function layoutNetwork(groups: Group[], expanded: Set<string>) {
  const byParent = new Map<string, Group[]>()
  const ids = new Set(groups.map((group) => group.id))
  const roots = groups.filter((group) => !group.parentGroupId || !ids.has(group.parentGroupId))
  for (const group of groups) if (group.parentGroupId && ids.has(group.parentGroupId)) {
    const children = byParent.get(group.parentGroupId) ?? []
    children.push(group)
    byParent.set(group.parentGroupId, children)
  }
  const reachable = new Set<string>()
  function mark(group: Group) {
    if (reachable.has(group.id)) return
    reachable.add(group.id)
    for (const child of byParent.get(group.id) ?? []) mark(child)
  }
  roots.forEach(mark)
  for (const group of groups) if (!reachable.has(group.id)) { roots.push(group); mark(group) }
  const visited = new Set<string>()
  function build(group: Group): TreeNode | null {
    if (visited.has(group.id)) return null
    visited.add(group.id)
    const leaderMember = group.members.find((person) => person.id === group.leader.id)
    const spouse = group.groupType === "Couples" && leaderMember?.spouseId ? group.members.find((person) => person.id === leaderMember.spouseId) : undefined
    const node: TreeNode = { key: `group:${group.id}`, label: group.name, detail: `Leader: ${nameOf(group.leader)}${spouse ? ` & ${nameOf(spouse)} (spouse)` : ""}`, group, children: [] }
    if (!expanded.has(group.id)) return node
    const childGroups = byParent.get(group.id) ?? []
    const assigned = new Set<string>()
    const paired = new Set<string>()
    const roster = group.members.filter((person) => person.id !== group.leader.id && person.id !== spouse?.id)
    for (const member of roster) {
      if (paired.has(member.id)) continue
      const partner = group.groupType === "Couples" ? roster.find((person) => person.id === member.spouseId) : undefined
      paired.add(member.id)
      if (partner) paired.add(partner.id)
      const people = partner ? [member, partner] : [member]
      const personNode: TreeNode = { key: `member:${group.id}:${member.id}`, label: people.map(nameOf).join(" & "), detail: people.map((person) => person.groupStatus && person.groupStatus !== "Member" ? `${nameOf(person)}: ${person.groupStatus}` : "").filter(Boolean).join(" · ") || (partner ? "Couple" : "Member"), people, children: [] }
      for (const child of childGroups) if (people.some((person) => person.id === child.leader.id)) {
        assigned.add(child.id)
        const next = build(child)
        if (next) personNode.children.push(next)
      }
      node.children.push(personNode)
    }
    for (const child of childGroups) if (!assigned.has(child.id)) {
      const next = build(child)
      if (next) {
        if (child.leader.id !== group.leader.id && child.leader.id !== spouse?.id) next.detail += " · Leader not on parent roster"
        node.children.push(next)
      }
    }
    return node
  }
  const trees = roots.map(build).filter((node): node is TreeNode => node !== null)
  const nodes: PlacedNode[] = []
  const edges: { from: PlacedNode; to: PlacedNode }[] = []
  let cursor = 0
  function place(node: TreeNode, depth: number): PlacedNode {
    const children = node.children.map((child) => place(child, depth + 1))
    const x = children.length ? (children[0].x + children[children.length - 1].x) / 2 : cursor++ * (WIDTH + X_GAP)
    const placed = { node, x, y: depth * (HEIGHT + Y_GAP) }
    nodes.push(placed)
    children.forEach((child) => edges.push({ from: placed, to: child }))
    return placed
  }
  trees.forEach((tree) => { place(tree, 0); cursor++ })
  return { nodes, edges }
}

export function DGroupNetwork({ groups }: { groups: Group[] }) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [search, setSearch] = useState("")
  const [view, setView] = useState({ x: 32, y: 32, scale: 1 })
  const [offsets, setOffsets] = useState<Record<string, { x: number; y: number }>>({})
  const [selected, setSelected] = useState<string | null>(null)
  const nodeDrag = useRef<{ key: string; x: number; y: number; offsetX: number; offsetY: number } | null>(null)
  const drag = useRef<{ x: number; y: number; viewX: number; viewY: number } | null>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const { nodes, edges } = useMemo(() => layoutNetwork(groups, expanded), [groups, expanded])
  const selectedNode = nodes.find(({ node }) => node.key === selected)?.node
  const position = (item: PlacedNode) => ({ x: item.x + (offsets[item.node.key]?.x ?? 0), y: item.y + (offsets[item.node.key]?.y ?? 0) })
  const query = search.trim().toLocaleLowerCase()
  const results = useMemo(() => query ? groups.filter((group) => `${group.name} ${nameOf(group.leader)} ${group.members.map(nameOf).join(" ")}`.toLocaleLowerCase().includes(query)).slice(0, 20) : [], [groups, query])
  function toggle(id: string) {
    const next = new Set(expanded)
    if (next.has(id)) next.delete(id); else next.add(id)
    const before = nodes.find((item) => item.node.group?.id === id)
    const after = layoutNetwork(groups, next).nodes.find((item) => item.node.group?.id === id)
    if (before && after) setView((current) => ({ ...current, x: current.x + (before.x - after.x) * current.scale, y: current.y + (before.y - after.y) * current.scale }))
    setExpanded(next)
  }
  function focusGroup(group: Group) {
    const next = new Set(expanded)
    const byId = new Map(groups.map((item) => [item.id, item]))
    const seen = new Set<string>()
    let parent = group.parentGroupId
    while (parent && !seen.has(parent)) { seen.add(parent); next.add(parent); parent = byId.get(parent)?.parentGroupId ?? null }
    const target = layoutNetwork(groups, next).nodes.find((item) => item.node.group?.id === group.id)
    setExpanded(next)
    if (target) { const point = position(target); setView({ x: (canvas.current?.clientWidth ?? 600) / 2 - (point.x + WIDTH / 2), y: 50 - point.y, scale: 1 }); setSelected(target.node.key) }
    setSearch("")
  }
  function zoom(factor: number) { setView((current) => ({ ...current, scale: Math.max(0.25, Math.min(2, current.scale * factor)) })) }
  return <section aria-label="DGroup network" className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className="font-semibold">DGroup network</h2><p className="text-sm text-muted-foreground">Drag the canvas to pan, or drag a node by its handle. Select a node for details.</p></div>
      <div className="relative w-full max-w-sm"><label htmlFor="network-search" className="text-sm font-medium">Find a group or person</label><Input id="network-search" className="mt-1" placeholder="Search the network" value={search} onChange={(event) => setSearch(event.target.value)} />
        {query && <div className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border bg-popover p-1 shadow-md">{results.length ? results.map((group) => <button key={group.id} type="button" className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted" onClick={() => focusGroup(group)}><span className="font-medium">{group.name}</span><span className="block text-xs text-muted-foreground">{nameOf(group.leader)}</span></button>) : <p className="px-3 py-2 text-sm text-muted-foreground">No matching groups or people.</p>}</div>}
      </div>
    </div>
    <div ref={canvas} aria-label="Interactive DGroup network canvas" className="relative h-[min(70vh,720px)] min-h-[420px] overflow-hidden rounded-lg border bg-muted/20 touch-none cursor-grab active:cursor-grabbing" onPointerDown={(event) => { if (event.button !== 0 || (event.target as HTMLElement).closest("button, a")) return; drag.current = { x: event.clientX, y: event.clientY, viewX: view.x, viewY: view.y }; event.currentTarget.setPointerCapture(event.pointerId) }} onPointerMove={(event) => { if (drag.current) setView((current) => ({ ...current, x: drag.current!.viewX + event.clientX - drag.current!.x, y: drag.current!.viewY + event.clientY - drag.current!.y })) }} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}>
      {!groups.length && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">No DGroups yet. Add a DGroup to start the network.</p>}
      <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
        <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" aria-hidden="true">{edges.map(({ from, to }) => { const a = position(from); const b = position(to); const x1 = a.x + WIDTH / 2; const y1 = a.y + HEIGHT; const x2 = b.x + WIDTH / 2; const y2 = b.y; const mid = (y1 + y2) / 2; return <path key={`${from.node.key}-${to.node.key}`} d={`M ${x1} ${y1} V ${mid} H ${x2} V ${y2}`} fill="none" stroke="var(--border)" strokeWidth="2" /> })}</svg>
        {nodes.map((item) => { const { node } = item; const { x, y } = position(item); return <div key={node.key} style={{ left: x, top: y, width: WIDTH, height: HEIGHT }} className={`absolute flex flex-col rounded-lg border bg-card p-2 text-card-foreground shadow-sm cursor-default ${selected === node.key ? "ring-2 ring-ring" : ""}`}>
          <div className="flex min-w-0 items-start gap-1"><button type="button" aria-label={`Move ${node.label}`} title="Drag to move; use arrow keys for precise movement" className="shrink-0 cursor-grab rounded p-1 text-muted-foreground hover:bg-muted active:cursor-grabbing" onPointerDown={(event) => { event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); const offset = offsets[node.key] ?? { x: 0, y: 0 }; nodeDrag.current = { key: node.key, x: event.clientX, y: event.clientY, offsetX: offset.x, offsetY: offset.y } }} onPointerMove={(event) => { const start = nodeDrag.current; if (!start || start.key !== node.key) return; event.stopPropagation(); setOffsets((current) => ({ ...current, [node.key]: { x: start.offsetX + (event.clientX - start.x) / view.scale, y: start.offsetY + (event.clientY - start.y) / view.scale } })) }} onPointerUp={(event) => { event.stopPropagation(); nodeDrag.current = null }} onPointerCancel={() => { nodeDrag.current = null }} onKeyDown={(event) => { const delta = event.shiftKey ? 40 : 10; const directions: Record<string, [number, number]> = { ArrowLeft: [-delta, 0], ArrowRight: [delta, 0], ArrowUp: [0, -delta], ArrowDown: [0, delta] }; const direction = directions[event.key]; if (!direction) return; event.preventDefault(); setOffsets((current) => ({ ...current, [node.key]: { x: (current[node.key]?.x ?? 0) + direction[0], y: (current[node.key]?.y ?? 0) + direction[1] } })) }}><IconGripVertical size={16} /></button>
          <button type="button" aria-label={`View details for ${node.label}`} aria-pressed={selected === node.key} onClick={() => setSelected(node.key)} className="min-w-0 flex-1 rounded p-1 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><span className="block truncate text-sm font-semibold">{node.label}</span><span className="mt-1 block text-xs text-muted-foreground">{node.group ? `${node.group.groupType === "Couples" ? "Couples DGroup" : "Regular DGroup"} · ${node.group.status}` : node.detail}</span></button>
          {node.group && <button type="button" aria-label={`${expanded.has(node.group.id) ? "Collapse" : "Expand"} ${node.label}`} aria-expanded={expanded.has(node.group.id)} onClick={() => toggle(node.group!.id)} className="flex size-6 shrink-0 items-center justify-center rounded border hover:bg-muted">{expanded.has(node.group.id) ? "−" : "+"}</button>}</div>
          {node.group && <p className="mt-auto line-clamp-2 px-1 text-xs">{node.detail}{node.group.parentSatellite ? ` · Reports to ${node.group.parentSatellite}` : ""}</p>}
        </div>})}
      </div>
      <div className="absolute bottom-4 left-4 flex gap-1 rounded-lg border bg-background p-1 shadow-sm" aria-label="Canvas controls"><button type="button" aria-label="Zoom in" onClick={() => zoom(1.2)} className="rounded p-2 hover:bg-muted"><IconPlus size={16} /></button><button type="button" aria-label="Zoom out" onClick={() => zoom(1 / 1.2)} className="rounded p-2 hover:bg-muted"><IconMinus size={16} /></button><button type="button" aria-label="Reset canvas and node positions" onClick={() => { setView({ x: 32, y: 32, scale: 1 }); setOffsets({}) }} className="rounded p-2 hover:bg-muted"><IconRefresh size={16} /></button></div>
    </div>
    {selectedNode && <aside aria-label="Selected node details" className="rounded-lg border bg-card p-4"><div className="flex items-start justify-between gap-4"><div><h3 className="font-semibold">{selectedNode.label}</h3><p className="mt-1 text-sm text-muted-foreground">{selectedNode.detail}</p></div><button type="button" aria-label="Close node details" onClick={() => setSelected(null)} className="rounded p-1 hover:bg-muted"><IconX size={18} /></button></div>{selectedNode.group ? <div className="mt-3 space-y-2 text-sm"><p>{selectedNode.group.groupType === "Couples" ? "Couples DGroup" : "Regular DGroup"} · {selectedNode.group.status} · {selectedNode.group.members.length} members</p>{selectedNode.group.parentSatellite && <p>Reports to {selectedNode.group.parentSatellite}</p>}<Link href={`/small-groups/${selectedNode.group.id}`} className="inline-block underline decoration-dashed underline-offset-2">Open DGroup</Link></div> : <div className="mt-3 flex flex-wrap gap-4 text-sm">{selectedNode.people?.map((person) => <Link key={person.id} href={`/members/${person.id}`} className="underline decoration-dashed underline-offset-2">Open {nameOf(person)}’s profile</Link>)}</div>}</aside>}
    <p className="text-xs text-muted-foreground">Select a node for details. Drag its handle or use the arrow keys to move it. Reset restores the layout.</p>
  </section>
}
