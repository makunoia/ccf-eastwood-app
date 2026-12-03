"use client"

import { useCallback, useId, useMemo, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { IconArrowsMaximize, IconArrowsMinimize, IconFocusCentered, IconMinus, IconPlus, IconRefresh, IconSearch, IconX } from "@tabler/icons-react"
import { buildNetworkGraph, connectedNetworkGroups, withoutIsolatedNetworkNodes, layoutNetwork, networkEdgePath, personName, type NetworkGroup, type NetworkLayout, type NetworkNode } from "@/lib/small-groups/network"
import { useNetworkCanvas } from "@/lib/hooks/use-network-canvas"
import { dGroupLeaders, isDGroupLeader } from "@/lib/small-groups/leadership"
import styles from "./dgroup-network.module.css"

const LAYOUTS: { id: NetworkLayout; label: string }[] = [{ id: "radial", label: "Radial" }, { id: "topdown", label: "Top-down" }, { id: "horizontal", label: "Horizontal" }]
type NetworkScope = "linked" | "with-lines" | "all"

export default function NetworkCanvas({ groups }: { groups: NetworkGroup[] }) {
  const [mode, setMode] = useState<NetworkLayout>("radial")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [fullscreen, setFullscreen] = useState(false)
  const [scope, setScope] = useState<NetworkScope>("linked")
  const descriptionId = useId()
  const allGraph = useMemo(() => buildNetworkGraph(groups), [groups])
  const graph = useMemo(() => scope === "linked"
    ? buildNetworkGraph(connectedNetworkGroups(groups))
    : scope === "with-lines" ? withoutIsolatedNetworkNodes(allGraph) : allGraph, [groups, allGraph, scope])
  const positioned = useMemo(() => layoutNetwork(graph, mode), [graph, mode])
  const byId = useMemo(() => new Map(positioned.map((node) => [node.id, node])), [positioned])
  const select = useCallback((id: string | null) => setSelectedId(id), [])
  const { svg, world, nodeElements, edgeElements, registerLabel, fit, focus, zoom, reset, moveNode, onPointerDown, onPointerMove, onPointerUp, onPointerCancel } = useNetworkCanvas(positioned, graph.edges, mode, select)
  const selected = selectedId ? byId.get(selectedId) : null
  const active = hoverId ?? selectedId
  const cluster = useMemo(() => {
    if (!active) return null
    const node = byId.get(active)
    if (!node) return null
    const groupIds = new Set((node.group ? [node.group] : node.leads.length ? node.leads : node.belongsTo).map((group) => group.id))
    const ids = new Set([active])
    for (const edge of graph.edges) if (groupIds.has(edge.groupId)) { ids.add(edge.source); ids.add(edge.target) }
    return ids
  }, [active, byId, graph])
  const query = search.trim().toLocaleLowerCase()
  const matches = useMemo(() => query ? new Set(graph.nodes.filter((node) => `${node.name} ${node.leads.map((group) => group.name).join(" ")} ${node.belongsTo.map((group) => group.name).join(" ")}`.toLocaleLowerCase().includes(query)).map((node) => node.id)) : null, [query, graph])
  const searchResults = matches ? graph.nodes.filter((node) => matches.has(node.id)).sort((a, b) => Number(Boolean(b.group)) - Number(Boolean(a.group))).slice(0, 15) : []
  const visibleIds = matches ?? cluster
  const selectedGroups = selected?.group ? [selected.group] : selected?.satellite
    ? graph.edges.filter((edge) => edge.source === selected.id).map((edge) => graph.groups.get(edge.groupId)!).filter(Boolean)
    : selected?.leads ?? []
  const direct = [...new Set(selectedGroups.flatMap((group) => group.members.map((member) => graph.personNodes.get(member.id)!)))].filter((id) => id !== selectedId).map((id) => byId.get(id)!).filter(Boolean)
  const upstream = selected ? [...new Set([
    ...selected.belongsTo.flatMap((group) => dGroupLeaders(group).map((leader) => graph.personNodes.get(leader.id)!)),
    ...selectedGroups.flatMap((group) => group.parentGroupId ? [graph.groupNodes.get(group.parentGroupId)!] : []),
    ...selectedGroups.flatMap((group) => group.parentSatellite ? [`satellite:${group.parentSatellite}`] : []),
  ])].filter((id) => id !== selected.id).map((id) => byId.get(id)!).filter(Boolean) : []
  const leaders = graph.nodes.reduce((sum, node) => sum + node.people.filter((person) => node.leads.some((group) => isDGroupLeader(group, person.id))).length, 0)
  const members = graph.nodes.reduce((sum, node) => sum + node.people.length, 0)
  const roots = positioned.filter((node) => node.depth === 0)
  const hiddenGroups = groups.length - graph.groups.size
  function changeScope(value: string) {
    if (value !== "linked" && value !== "with-lines" && value !== "all") return
    setScope(value)
    setSelectedId(null)
    setHoverId(null)
    setSearch("")
  }
  function goto(node: NetworkNode) { setSelectedId(node.id); setHoverId(null); setSearch(""); focus(node.id) }

  return <section className={`${styles.canvas} ${fullscreen ? styles.fullscreen : ""}`} aria-label="DGroup network explorer" onKeyDown={(event) => { if (event.key === "Escape") { setSelectedId(null); setSearch(""); setFullscreen(false) } }}>
    <svg ref={svg} className={styles.viewport} aria-label="Interactive DGroup network" aria-describedby={descriptionId} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
      <desc id={descriptionId}>Each DGroup has a labeled branch connecting its leaders and members. Leaders have individual dots; paired member dots represent verified spouses with the same group memberships. Select a person or group for details, drag to reposition it, or drag the background to pan. Use arrow keys on a focused person or group to move it.</desc>
      <g ref={world}>
        {mode === "radial" && roots.length === 1 && graph.edges.length > 8 && roots.map((root) => <g key={root.id} opacity="0.25" aria-hidden="true">{[120, 240, 360].map((radius) => <circle key={radius} cx={root.x} cy={root.y} r={radius} fill="none" stroke="var(--network-line)" strokeWidth="1" strokeDasharray="2 7" />)}</g>)}
        <g aria-hidden="true">{graph.edges.map((edge) => {
          const source = byId.get(edge.source)!
          const target = byId.get(edge.target)!
          const highlighted = cluster?.has(edge.source) && cluster.has(edge.target)
          const dim = visibleIds && (!visibleIds.has(edge.source) || !visibleIds.has(edge.target))
          return <path key={edge.id} data-group-id={edge.groupId} data-edge-kind={edge.kind} ref={(element) => { if (element) edgeElements.current.set(edge.id, element); else edgeElements.current.delete(edge.id) }} d={networkEdgePath(source, target, mode, edge.kind)} fill="none" stroke={highlighted ? "var(--network-accent)" : "var(--network-line)"} strokeWidth={highlighted ? 1.7 : 1} strokeDasharray={edge.kind === "accountability" ? "4 5" : undefined} opacity={dim ? 0.15 : 0.85} />
        })}</g>
        {positioned.map((node) => {
          const isLeader = node.leads.length > 0
          const isSelected = selectedId === node.id
          const radius = node.satellite ? 9 : isLeader ? 7 : 4.5
          const dim = visibleIds && !visibleIds.has(node.id)
          const showLabel = node.group || isLeader || node.satellite || isSelected || hoverId === node.id || matches?.has(node.id) || cluster?.has(node.id)
          const left = mode === "radial" && Math.cos(node.angle) < -0.15 && node.depth > 0
          const labelX = mode === "topdown" || node.depth === 0 ? 0 : left ? -17 : 17
          const labelY = node.group ? -12 : mode === "topdown" || node.depth === 0 ? -20 : 1
          const secondary = node.group ? `${node.group.groupType} · ${dGroupLeaders(node.group).map(personName).join(" & ")}` : node.leads.length > 1 ? `Leads ${node.leads.length} DGroups` : null
          return <g key={node.id} ref={(element) => { if (element) nodeElements.current.set(node.id, element); else nodeElements.current.delete(node.id) }} transform={`translate(${node.x},${node.y})`} data-network-node={node.id} data-group-id={node.group?.id} data-node-kind={node.group ? "group" : node.people.length === 2 ? "couple" : node.satellite ? "satellite" : "person"} className={`${styles.node} ${node.group ? styles.branch : ""}`} role="button" tabIndex={0} aria-label={`View ${node.name}${node.group ? `, ${node.group.groupType} DGroup` : isLeader ? ", DGroup leader" : node.people.length === 2 ? ", couple" : ""}`} aria-pressed={isSelected} opacity={dim ? 0.22 : 1} onMouseEnter={() => setHoverId(node.id)} onMouseLeave={() => setHoverId(null)} onFocus={() => setHoverId(node.id)} onBlur={() => setHoverId(null)} onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedId(node.id) }
            const step = event.shiftKey ? 40 : 10
            const directions: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
            const delta = directions[event.key]
            if (delta) { event.preventDefault(); moveNode(node.id, ...delta) }
          }}>
            <title>{node.name}{node.leads.length ? ` · Leads ${node.leads.map((group) => group.name).join(", ")}` : ""}</title>
            <circle r="22" fill="transparent" />
            {!node.group && <><circle className={styles.focusRing} r="17" fill="none" stroke="var(--network-accent)" />
            {(isSelected || hoverId === node.id) && <circle r="16" fill="none" stroke="var(--network-accent)" strokeWidth="1" />}
            <circle cx={node.people.length === 2 ? -4 : 0} r={radius} fill={node.satellite || node.leads.some((group) => isDGroupLeader(group, node.people[0]?.id)) ? "var(--network-fg)" : "var(--network-bg)"} stroke={isSelected || cluster?.has(node.id) ? "var(--network-accent)" : "var(--network-fg)"} strokeWidth="1.2" /></>}
            {node.people.length === 2 && <circle cx="5" r={radius} fill={node.leads.some((group) => isDGroupLeader(group, node.people[1].id)) ? "var(--network-fg)" : "var(--network-bg)"} stroke={isSelected || cluster?.has(node.id) ? "var(--network-accent)" : "var(--network-fg)"} strokeWidth="1.2" />}
            {node.satellite && <circle r="13" fill="none" stroke="var(--network-muted)" strokeDasharray="2 3" />}
            {showLabel && <text ref={(element) => registerLabel(node.id, element, isSelected ? 100 : hoverId === node.id ? 90 : matches?.has(node.id) ? 80 : node.group ? cluster?.has(node.id) ? 70 : 25 : node.depth === 0 ? 20 : 10, secondary ? 34 : 18)} className={styles.label} data-label-x={labelX} data-label-anchor={labelX === 0 ? "middle" : left ? "end" : "start"} x={labelX} y={labelY} textAnchor={labelX === 0 ? "middle" : left ? "end" : "start"} dominantBaseline="middle"><tspan x={labelX}>{node.name}</tspan>{secondary && <tspan data-label-secondary="true" data-label-compact={node.group?.groupType} data-label-full={secondary} className={styles.branchMeta} x={labelX} dy="16">{secondary}</tspan>}</text>}
          </g>
        })}
      </g>
    </svg>
    <header className={styles.header}><div className={styles.eyebrow}>CCF Eastwood · DGroups</div><h2 className={styles.title}>Network of fellowship</h2><div className={styles.stats}><span>{members} people</span><span>{graph.groups.size} groups</span><span>{leaders} leaders</span></div></header>
    <div className={styles.scope}>
      <Select value={scope} onValueChange={changeScope}>
        <SelectTrigger className={styles.scopeTrigger} aria-label="Network visibility"><SelectValue /></SelectTrigger>
        <SelectContent className={styles.scopeContent} position="popper" align="start">
          <SelectItem value="linked">Hide standalone DGroups</SelectItem>
          <SelectItem value="with-lines">Hide isolated dots only</SelectItem>
          <SelectItem value="all">Show all DGroups</SelectItem>
        </SelectContent>
      </Select>
      <span role="status">{hiddenGroups ? `${hiddenGroups} DGroup${hiddenGroups === 1 ? "" : "s"} hidden` : "All DGroups shown"}</span>
    </div>
    <div className={styles.toolbar}><div className={styles.layouts} aria-label="Network layout">{LAYOUTS.map((layout) => <Button variant="ghost" key={layout.id} type="button" aria-pressed={mode === layout.id} onClick={() => { setMode(layout.id); setHoverId(null) }}>{layout.label}</Button>)}</div><Button variant="ghost" type="button" className={styles.iconButton} aria-label={fullscreen ? "Exit expanded canvas" : "Expand canvas"} onClick={() => { setFullscreen(!fullscreen) }}>{fullscreen ? <IconArrowsMinimize size={16} /> : <IconArrowsMaximize size={16} />}</Button></div>
    <div className={styles.search}><label className={styles.searchField}><IconSearch size={14} aria-hidden="true" /><span className="sr-only">Find a person or DGroup</span><Input className="h-auto rounded-none border-0 bg-transparent p-0 text-xs shadow-none focus-visible:ring-0 dark:bg-transparent" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a person or DGroup" />{search && <Button variant="ghost" type="button" aria-label="Clear search" onClick={() => setSearch("")}><IconX size={14} /></Button>}</label>{matches && <div className={styles.results} aria-label="Search results">{searchResults.length ? searchResults.map((node) => <Button variant="ghost" key={node.id} type="button" onClick={() => goto(node)}>{node.name}<small>{node.group ? `${node.group.groupType} DGroup` : node.leads.map((group) => group.name).join(", ") || node.belongsTo.map((group) => group.name).join(", ")}</small></Button>) : <p className="p-3 text-xs">No people or DGroups match.</p>}</div>}</div>
    {selected && <aside className={styles.panel} aria-label={selected.group ? "DGroup details" : "Person details"}>
      <div className={styles.panelHeader}>
        <span className={styles.eyebrow}>{selected.group ? `${selected.group.groupType} DGroup` : selected.satellite ? "Other satellite" : selected.people.length === 2 ? "Couple" : selected.leads.length ? "DGroup leader" : "Member"}</span>
        <Button variant="ghost" type="button" aria-label="Close details" onClick={() => setSelectedId(null)}><IconX size={16} /></Button>
      </div>
      <h3>{selected.name}</h3>
      {(selected.group?.groupType === "Couples" || selected.leads.some((group) => group.groupType === "Couples")) && <p>Spouses lead Couples DGroups together. Membership and Regular DGroup leadership remain individual.</p>}
      <dl>
        {selected.group && <><dt>Led by</dt><dd>{dGroupLeaders(selected.group).map((leader) => <Button variant="ghost" key={leader.id} type="button" className={styles.connection} onClick={() => goto(byId.get(graph.personNodes.get(leader.id)!)!)}>{personName(leader)}</Button>)}</dd><dt>Status</dt><dd>{selected.group.status}</dd></>}
        {selected.belongsTo.length > 0 && <><dt>Belongs to</dt><dd>{selected.belongsTo.map((group) => <p key={group.id}>
          <Link href={`/small-groups/${group.id}`}>{group.name}</Link>
          {selected.people.length === 2 ? ` (${selected.people.filter((person) => group.members.some((member) => member.id === person.id)).map(personName).join(" & ")})` : ""}
        </p>)}</dd></>}
        {selected.leads.length > 0 && <><dt>Leads</dt><dd>{selected.leads.map((group) => <p key={group.id}>
          <Link href={`/small-groups/${group.id}`}>{group.name}</Link> · {group.groupType} · {group.status}
          {group.groupType === "Couples" ? ` · ${dGroupLeaders(group).map(personName).join(" & ")}` : ""}
        </p>)}</dd></>}
        {upstream.length > 0 && <><dt>Connected through</dt><dd>{upstream.map((node) => <Button variant="ghost" key={node.id} type="button" className="h-auto min-h-9 w-full justify-start px-0 text-left text-xs whitespace-normal underline decoration-dashed underline-offset-4" onClick={() => goto(node)}>{node.name}</Button>)}</dd></>}
      </dl>
      {direct.length > 0 && <><div className={styles.eyebrow}>Group members · {direct.reduce((sum, node) => sum + node.people.length, 0)}</div>{direct.map((node) => <Button variant="ghost" key={node.id} type="button" className={styles.connection} onClick={() => goto(node)}><span className={`${styles.dot} ${node.leads.length ? styles.solid : ""}`} /><span>{node.name}</span></Button>)}</>}
      <div className={styles.personLinks}>{selected.group && <Link href={`/small-groups/${selected.group.id}`}>Open DGroup</Link>}{selected.people.map((person) => <Link key={person.id} href={`/members/${person.id}`}>Open {personName(person)}’s profile</Link>)}</div>
      <p className={styles.note}>Dragging changes this view only. DGroup assignments stay the same.</p>
    </aside>}
    <div className={styles.legend} aria-label="Network legend"><span><i className={`${styles.dot} ${styles.solid}`} />Leader</span><span><i className={styles.dot} />Member</span><span><i className={`${styles.dot} ${styles.pair}`} />Couple</span><span><i className={styles.dashed} />Group accountability</span></div>
    <div className={styles.controls}><span>Drag to explore · Scroll to zoom</span><Button variant="ghost" type="button" className={styles.iconButton} aria-label="Zoom out" onClick={() => zoom(1 / 1.2)}><IconMinus size={16} /></Button><Button variant="ghost" type="button" className={styles.iconButton} aria-label="Zoom in" onClick={() => zoom(1.2)}><IconPlus size={16} /></Button><Button variant="ghost" type="button" className={styles.iconButton} aria-label="Fit network to screen" onClick={fit}><IconFocusCentered size={16} /></Button><Button variant="ghost" type="button" className={styles.iconButton} aria-label="Reset node positions" onClick={reset}><IconRefresh size={16} /></Button></div>
    {!graph.nodes.length && <div className={styles.empty}>
      {groups.length ? <><p>{scope === "linked" ? "No DGroups are linked to another DGroup or satellite yet." : "No member or leadership connections to show."}</p><Button variant="ghost" type="button" onClick={() => changeScope("all")}>Show all DGroups</Button></> : <><p>No DGroups to explore yet.</p><p>Create a DGroup and add members to start your network.</p></>}
    </div>}
  </section>
}
