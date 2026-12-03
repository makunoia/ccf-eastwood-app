"use client"

import { useCallback, useId, useMemo, useState, type CSSProperties } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { IconArrowsMaximize, IconArrowsMinimize, IconFocusCentered, IconMinus, IconPlus, IconRefresh, IconSearch, IconX } from "@tabler/icons-react"
import { buildNetworkGraph, connectedNetworkGroups, withoutIsolatedNetworkNodes, layoutNetworkScene, networkEdgePath, networkSectorPath, networkGroupColor, personName, type NetworkGroup, type NetworkLayout, type NetworkNode } from "@/lib/small-groups/network"
import { useNetworkCanvas } from "@/lib/hooks/use-network-canvas"
import { compactNetworkLabel } from "@/lib/small-groups/network-labels"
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
  const scene = useMemo(() => layoutNetworkScene(graph, mode), [graph, mode])
  const positioned = scene.nodes
  const byId = useMemo(() => new Map(positioned.map((node) => [node.id, node])), [positioned])
  const select = useCallback((id: string | null) => setSelectedId(id), [])
  const { svg, world, nodeElements, edgeElements, registerLabel, fit, focus, zoom, reset, moveNode, onPointerDown, onPointerMove, onPointerUp, onPointerCancel } = useNetworkCanvas(positioned, graph.edges, mode, select, scene.sectors)
  const selected = selectedId ? byId.get(selectedId) : null
  const selectedGroup = selectedId?.startsWith("group:") ? graph.groups.get(selectedId.slice(6)) : null
  const active = hoverId ?? selectedId
  const activeGroups = useMemo(() => {
    if (active?.startsWith("group:")) return new Set([active.slice(6)])
    const node = active ? byId.get(active) : null
    return node ? new Set((node.leads.length ? node.leads : node.belongsTo).map((group) => group.id)) : null
  }, [active, byId])
  const cluster = useMemo(() => {
    if (!active) return null
    const ids = new Set(byId.has(active) ? [active] : [])
    for (const groupId of activeGroups ?? []) {
      const group = graph.groups.get(groupId)
      if (group) ids.add(graph.personNodes.get(group.leader.id)!)
    }
    for (const edge of graph.edges) if (activeGroups?.has(edge.groupId)) { ids.add(edge.source); ids.add(edge.target) }
    return ids
  }, [active, activeGroups, byId, graph])
  const query = search.trim().toLocaleLowerCase()
  const matches = useMemo(() => query ? new Set(graph.nodes.filter((node) => `${node.name} ${node.leads.map((group) => group.name).join(" ")} ${node.belongsTo.map((group) => group.name).join(" ")}`.toLocaleLowerCase().includes(query)).map((node) => node.id)) : null, [query, graph])
  const searchResults = matches ? graph.nodes.filter((node) => matches.has(node.id)).slice(0, 15) : []
  const groupResults = query ? [...graph.groups.values()].filter((group) => group.name.toLocaleLowerCase().includes(query)).slice(0, 8) : []
  const visibleIds = matches ?? cluster
  const activeColor = activeGroups?.size === 1 ? `var(--network-sector-${networkGroupColor([...activeGroups][0])})` : "var(--network-accent)"
  const selectedGroups = selectedGroup ? [selectedGroup] : selected?.satellite
    ? graph.edges.filter((edge) => edge.source === selected.id).map((edge) => graph.groups.get(edge.groupId)!).filter(Boolean)
    : selected?.leads ?? []
  const direct = [...new Set(selectedGroups.flatMap((group) => group.members.map((member) => graph.personNodes.get(member.id)!)))].filter((id) => id !== selectedId).map((id) => byId.get(id)!).filter(Boolean)
  const upstream = selected || selectedGroup ? [...new Set([
    ...(selected?.belongsTo ?? []).flatMap((group) => dGroupLeaders(group).map((leader) => graph.personNodes.get(leader.id)!)),
    ...selectedGroups.flatMap((group) => group.parentGroupId && graph.groups.has(group.parentGroupId) ? [graph.personNodes.get(graph.groups.get(group.parentGroupId)!.leader.id)!] : []),
    ...selectedGroups.flatMap((group) => group.parentSatellite ? [`satellite:${group.parentSatellite}`] : []),
  ])].filter((id) => id !== selected?.id).map((id) => byId.get(id)!).filter(Boolean) : []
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
  function gotoGroup(group: NetworkGroup) { setSelectedId(`group:${group.id}`); setHoverId(null); setSearch(""); focus(mode === "radial" ? `group:${group.id}` : graph.personNodes.get(group.leader.id)!) }

  return <section className={`${styles.canvas} ${fullscreen ? styles.fullscreen : ""}`} aria-label="DGroup network explorer" onKeyDown={(event) => { if (event.key === "Escape") { setSelectedId(null); setSearch(""); setFullscreen(false) } }}>
    <svg ref={svg} className={styles.viewport} role="group" aria-label="Interactive DGroup network" aria-describedby={descriptionId} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
      <desc id={descriptionId}>Direct lines connect DGroup leaders and members. Couples share one paired node. In Radial view, shaded DGroup sectors share a center and expand in concentric layers. Hover or focus a sector to highlight its own members and connections; select it for details. Drag or use arrow keys to pan Radial view. In the other layouts, drag a person to reposition them.</desc>
      <g ref={world}>
        {scene.sectors.map((sector) => {
          const group = graph.groups.get(sector.groupId)!
          const highlighted = activeGroups?.has(group.id) ?? false
          const selected = selectedGroup?.id === group.id
          const searchDim = query && !groupResults.some((result) => result.id === group.id) && !group.members.some((member) => matches?.has(graph.personNodes.get(member.id)!)) && !matches?.has(sector.leaderId)
          return <g key={sector.id} data-network-group={group.id} data-sector-highlighted={highlighted} data-sector-selected={selected} data-sector-center={`${sector.center.x},${sector.center.y}`} data-sector-depth={sector.depth} className={styles.sector} style={{ "--sector-color": `var(--network-sector-${networkGroupColor(group.id)})` } as CSSProperties} role={sector.label ? "button" : undefined} tabIndex={sector.label ? 0 : undefined} aria-label={sector.label ? `View ${group.name}, ${group.groupType} DGroup` : undefined} aria-pressed={sector.label ? selected : undefined} aria-hidden={sector.label ? undefined : true} opacity={searchDim ? 0.18 : 1} onMouseEnter={() => setHoverId(`group:${group.id}`)} onMouseLeave={() => setHoverId(null)} onFocus={() => setHoverId(`group:${group.id}`)} onBlur={() => setHoverId(null)} onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedId(`group:${group.id}`) }
            const delta: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }
            if (delta[event.key]) { event.preventDefault(); moveNode(sector.leaderId, ...delta[event.key]) }
          }}><path d={networkSectorPath(sector)} vectorEffect="non-scaling-stroke" /><title>{group.name} · {group.groupType} · {group.members.length} members · Led by {dGroupLeaders(group).map(personName).join(" & ")}</title></g>
        })}
        {mode === "radial" && roots.map((root) => <circle key={root.id} cx={root.x} cy={root.y} r="60" fill="var(--network-panel)" stroke="var(--network-line)" vectorEffect="non-scaling-stroke" pointerEvents="none" aria-hidden="true" />)}
        <g aria-hidden="true">{graph.edges.map((edge) => {
          const source = byId.get(edge.source)!
          const target = byId.get(edge.target)!
          const highlighted = activeGroups?.has(edge.groupId)
          const dim = visibleIds && (!visibleIds.has(edge.source) || !visibleIds.has(edge.target))
          return <path key={edge.id} data-group-id={edge.groupId} data-edge-kind={edge.kind} ref={(element) => { if (element) edgeElements.current.set(edge.id, element); else edgeElements.current.delete(edge.id) }} d={networkEdgePath(source, target, mode, edge.kind)} fill="none" stroke={highlighted ? `var(--network-sector-${networkGroupColor(edge.groupId)})` : "var(--network-muted)"} strokeWidth={highlighted ? 1.7 : 1} strokeDasharray={edge.kind === "accountability" ? "4 5" : undefined} opacity={dim ? 0.15 : 0.75} vectorEffect="non-scaling-stroke" pointerEvents="none" />
        })}</g>
        {positioned.map((node) => {
          const isLeader = node.leads.length > 0
          const isSelected = selectedId === node.id
          const radius = node.satellite ? 9 : isLeader ? 7 : 4.5
          const dim = visibleIds && !visibleIds.has(node.id)
          const showLabel = mode === "radial" || isLeader || node.satellite || isSelected || hoverId === node.id || matches?.has(node.id) || cluster?.has(node.id)
          const left = mode === "radial" && Math.cos(node.angle) < -0.15 && node.depth > 0
          const labelX = mode === "topdown" || node.depth === 0 ? 0 : left ? -17 : 17
          const labelY = mode === "topdown" || node.depth === 0 ? 22 : 1
          const secondary = node.leads.length > 1 ? `Leads ${node.leads.length} DGroups` : null
          return <g key={node.id} ref={(element) => { if (element) nodeElements.current.set(node.id, element); else nodeElements.current.delete(node.id) }} transform={`translate(${node.x},${node.y})`} data-network-node={node.id} data-node-kind={node.people.length === 2 ? "couple" : node.satellite ? "satellite" : "person"} className={styles.node} role="button" tabIndex={0} aria-label={`View ${node.name}${isLeader ? ", DGroup leader" : node.people.length === 2 ? ", couple" : ""}`} aria-pressed={isSelected} opacity={dim ? 0.22 : 1} onMouseEnter={() => setHoverId(node.id)} onMouseLeave={() => setHoverId(null)} onFocus={() => setHoverId(node.id)} onBlur={() => setHoverId(null)} onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedId(node.id) }
            const step = event.shiftKey ? 40 : 10
            const directions: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
            const delta = directions[event.key]
            if (delta) { event.preventDefault(); moveNode(node.id, ...delta) }
          }}>
            <title>{node.name}{node.leads.length ? ` · Leads ${node.leads.map((group) => group.name).join(", ")}` : ""}</title>
            <circle r="22" fill="transparent" />
            <circle className={styles.focusRing} r="17" fill="none" stroke="var(--network-accent)" />
            {(isSelected || hoverId === node.id) && <circle r="16" fill="none" stroke="var(--network-accent)" strokeWidth="1" />}
            <circle cx={node.people.length === 2 ? -4 : 0} r={radius} fill={node.satellite || node.leads.some((group) => isDGroupLeader(group, node.people[0]?.id)) ? "var(--network-fg)" : "var(--network-bg)"} stroke={isSelected || cluster?.has(node.id) ? activeColor : "var(--network-fg)"} strokeWidth="1.2" />
            {node.people.length === 2 && <circle cx="5" r={radius} fill={node.leads.some((group) => isDGroupLeader(group, node.people[1].id)) ? "var(--network-fg)" : "var(--network-bg)"} stroke={isSelected || cluster?.has(node.id) ? activeColor : "var(--network-fg)"} strokeWidth="1.2" />}
            {node.satellite && <circle r="13" fill="none" stroke="var(--network-muted)" strokeDasharray="2 3" />}
            {showLabel && <text ref={(element) => registerLabel(node.id, element, isSelected ? 100 : hoverId === node.id ? 90 : matches?.has(node.id) ? 80 : node.depth === 0 ? 60 : 10, secondary ? 34 : 18)} className={styles.label} data-label-screen-y={node.depth === 0 ? 36 : undefined} data-label-x={labelX} data-label-anchor={labelX === 0 ? "middle" : left ? "end" : "start"} x={labelX} y={labelY} textAnchor={labelX === 0 ? "middle" : left ? "end" : "start"} dominantBaseline="middle"><tspan x={labelX}>{node.name}</tspan>{secondary && <tspan data-label-secondary="true" className={styles.branchMeta} x={labelX} dy="16">{secondary}</tspan>}</text>}
          </g>
        })}
        {scene.sectors.filter((sector) => sector.label).map((sector) => {
          const group = graph.groups.get(sector.groupId)!
          return <g key={`label:${sector.id}`} transform={`translate(${sector.label!.x},${sector.label!.y})`} data-network-group={group.id} className={styles.sectorCaption} aria-hidden="true" onMouseEnter={() => setHoverId(`group:${group.id}`)} onMouseLeave={() => setHoverId(null)}>
            <text className={styles.label} x="0" y="-6" textAnchor="middle" dominantBaseline="middle" ref={(element) => registerLabel(`sector:${sector.id}`, element, activeGroups?.has(group.id) ? 85 : 40, 34, sector.label!)}><tspan data-label-compact={compactNetworkLabel(group.name)} data-label-full={group.name} x="0">{group.name}</tspan><tspan data-label-secondary="true" data-label-compact={group.groupType} data-label-full={`${group.groupType} · ${dGroupLeaders(group).map(personName).join(" & ")}`} className={styles.branchMeta} x="0" dy="16">{group.groupType} · {dGroupLeaders(group).map(personName).join(" & ")}</tspan></text>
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
    <div className={styles.search}><label className={styles.searchField}><IconSearch size={14} aria-hidden="true" /><span className="sr-only">Find a person or DGroup</span><Input className="h-auto rounded-none border-0 bg-transparent p-0 text-xs shadow-none focus-visible:ring-0 dark:bg-transparent" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a person or DGroup" />{search && <Button variant="ghost" type="button" aria-label="Clear search" onClick={() => setSearch("")}><IconX size={14} /></Button>}</label>{matches && <div className={styles.results} aria-label="Search results">{groupResults.map((group) => <Button variant="ghost" key={group.id} type="button" onClick={() => gotoGroup(group)}>{group.name}<small>{group.groupType} DGroup</small></Button>)}{searchResults.map((node) => <Button variant="ghost" key={node.id} type="button" onClick={() => goto(node)}>{node.name}<small>{node.leads.map((group) => group.name).join(", ") || node.belongsTo.map((group) => group.name).join(", ")}</small></Button>)}{!groupResults.length && !searchResults.length && <p className="p-3 text-xs">No people or DGroups match.</p>}</div>}</div>
    {(selected || selectedGroup) && <aside className={styles.panel} aria-label={selectedGroup ? "DGroup details" : "Person details"}>
      <div className={styles.panelHeader}>
        <span className={styles.eyebrow}>{selectedGroup ? `${selectedGroup.groupType} DGroup` : selected?.satellite ? "Other satellite" : selected?.people.length === 2 ? "Couple" : selected?.leads.length ? "DGroup leader" : "Member"}</span>
        <Button variant="ghost" type="button" aria-label="Close details" onClick={() => setSelectedId(null)}><IconX size={16} /></Button>
      </div>
      <h3>{selectedGroup?.name ?? selected?.name}</h3>
      {(selectedGroup?.groupType === "Couples" || selected?.people.length === 2) && <p>Spouses lead Couples DGroups together. Membership and Regular DGroup leadership remain individual.</p>}
      <dl>
        {selectedGroup && <><dt>Led by</dt><dd>{dGroupLeaders(selectedGroup).map((leader) => <Button variant="ghost" key={leader.id} type="button" className={styles.connection} onClick={() => goto(byId.get(graph.personNodes.get(leader.id)!)!)}>{personName(leader)}</Button>)}</dd><dt>Status</dt><dd>{selectedGroup.status}</dd></>}
        {!!selected?.belongsTo.length && <><dt>Belongs to</dt><dd>{selected.belongsTo.map((group) => <p key={group.id}>
          <Link href={`/small-groups/${group.id}`}>{group.name}</Link>
          {selected.people.length === 2 ? ` (${selected.people.filter((person) => group.members.some((member) => member.id === person.id)).map(personName).join(" & ")})` : ""}
        </p>)}</dd></>}
        {!!selected?.leads.length && <><dt>Leads</dt><dd>{selected.leads.map((group) => <p key={group.id}>
          <Link href={`/small-groups/${group.id}`}>{group.name}</Link> · {group.groupType} · {group.status}
          {selected.people.length === 2 ? ` · ${dGroupLeaders(group).map(personName).join(" & ")}` : ""}
        </p>)}</dd></>}
        {upstream.length > 0 && <><dt>Connected through</dt><dd>{upstream.map((node) => <Button variant="ghost" key={node.id} type="button" className="h-auto min-h-9 w-full justify-start px-0 text-left text-xs whitespace-normal underline decoration-dashed underline-offset-4" onClick={() => goto(node)}>{node.name}</Button>)}</dd></>}
      </dl>
      {direct.length > 0 && <><div className={styles.eyebrow}>Group members · {direct.reduce((sum, node) => sum + node.people.length, 0)}</div>{direct.map((node) => <Button variant="ghost" key={node.id} type="button" className={styles.connection} onClick={() => goto(node)}><span className={`${styles.dot} ${node.leads.length ? styles.solid : ""}`} /><span>{node.name}</span></Button>)}</>}
      <div className={styles.personLinks}>{selectedGroup && <Link href={`/small-groups/${selectedGroup.id}`}>Open DGroup</Link>}{selected?.people.map((person) => <Link key={person.id} href={`/members/${person.id}`}>Open {personName(person)}’s profile</Link>)}</div>
      <p className={styles.note}>{mode === "radial" ? "Drag to pan. Hover or focus a sector to explore its DGroup." : "Dragging changes this view only. DGroup assignments stay the same."}</p>
    </aside>}
    <div className={styles.legend} aria-label="Network legend"><span><i className={`${styles.dot} ${styles.solid}`} />Leader</span><span><i className={styles.dot} />Member</span><span><i className={`${styles.dot} ${styles.pair}`} />Couple</span><span><i className={styles.dashed} />Group accountability</span></div>
    <div className={styles.controls}><span>Drag to explore · Scroll to zoom</span><Button variant="ghost" type="button" className={styles.iconButton} aria-label="Zoom out" onClick={() => zoom(1 / 1.2)}><IconMinus size={16} /></Button><Button variant="ghost" type="button" className={styles.iconButton} aria-label="Zoom in" onClick={() => zoom(1.2)}><IconPlus size={16} /></Button><Button variant="ghost" type="button" className={styles.iconButton} aria-label="Fit network to screen" onClick={fit}><IconFocusCentered size={16} /></Button><Button variant="ghost" type="button" className={styles.iconButton} aria-label="Reset node positions" onClick={reset}><IconRefresh size={16} /></Button></div>
    {!graph.nodes.length && <div className={styles.empty}>
      {groups.length ? <><p>{scope === "linked" ? "No DGroups are linked to another DGroup or satellite yet." : "No member or leadership connections to show."}</p><Button variant="ghost" type="button" onClick={() => changeScope("all")}>Show all DGroups</Button></> : <><p>No DGroups to explore yet.</p><p>Create a DGroup and add members to start your network.</p></>}
    </div>}
  </section>
}
