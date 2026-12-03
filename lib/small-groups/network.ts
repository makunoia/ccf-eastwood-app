import { dGroupLeaders } from "./leadership"

/** Client-safe person graph. Groups are background sectors, never graph vertices. */
export type NetworkPerson = {
  id: string
  firstName: string
  lastName: string
  groupStatus?: string | null
  spouseId?: string | null
}
export type NetworkGroup = {
  id: string
  name: string
  parentGroupId: string | null
  parentSatellite: string | null
  groupType: "Regular" | "Couples"
  status: string
  leader: NetworkPerson
  coLeader?: NetworkPerson | null
  members: NetworkPerson[]
}
export type NetworkNode = {
  id: string
  name: string
  people: NetworkPerson[]
  leads: NetworkGroup[]
  belongsTo: NetworkGroup[]
  satellite?: string
}
export type NetworkEdge = {
  id: string
  source: string
  target: string
  groupId: string
  kind: "membership" | "accountability"
}
export type NetworkGraph = ReturnType<typeof buildNetworkGraph>
export type NetworkLayout = "radial" | "topdown" | "horizontal"
export type Point = { x: number; y: number }
export type PositionedNode = NetworkNode & Point & { depth: number; angle: number; parentId: string | null }
export type NetworkSector = {
  id: string
  groupId: string
  leaderId: string
  center: Point
  startAngle: number
  endAngle: number
  innerRadius: number
  outerRadius: number
  depth: number
  label: Point | null
}
export const personName = (person: NetworkPerson) => `${person.firstName} ${person.lastName}`

/** Keep groups linked through leader membership, explicit parents, or a satellite. */
export function connectedNetworkGroups(groups: NetworkGroup[]): NetworkGroup[] {
  const ids = new Set(groups.map((group) => group.id))
  const connected = new Set<string>()
  const memberships = new Map<string, string[]>()
  const leadership = new Map<string, string[]>()
  for (const group of groups) for (const leader of dGroupLeaders(group)) {
    const list = leadership.get(leader.id) ?? []
    list.push(group.id)
    leadership.set(leader.id, list)
  }
  for (const group of groups) for (const member of group.members) {
    const list = memberships.get(member.id) ?? []
    list.push(group.id)
    memberships.set(member.id, list)
  }
  for (const group of groups) {
    if (group.parentGroupId && group.parentGroupId !== group.id && ids.has(group.parentGroupId)) {
      connected.add(group.id)
      connected.add(group.parentGroupId)
    }
    if (group.parentSatellite) connected.add(group.id)
    for (const sibling of dGroupLeaders(group).flatMap((leader) => leadership.get(leader.id) ?? [])) if (sibling !== group.id) {
      connected.add(group.id)
      connected.add(sibling)
    }
    for (const parent of dGroupLeaders(group).flatMap((leader) => memberships.get(leader.id) ?? [])) if (parent !== group.id) {
      connected.add(group.id)
      connected.add(parent)
    }
  }
  return groups.filter((group) => connected.has(group.id))
}

/** Remove only dots with no incoming or outgoing line, preserving small trees. */
export function withoutIsolatedNetworkNodes(graph: NetworkGraph): NetworkGraph {
  const connected = new Set(graph.edges.flatMap((edge) => [edge.source, edge.target]))
  const nodes = graph.nodes.filter((node) => connected.has(node.id))
  const groupIds = new Set(nodes.flatMap((node) => [...node.leads, ...node.belongsTo].map((group) => group.id)))
  return {
    ...graph,
    nodes,
    personNodes: new Map([...graph.personNodes].filter(([, nodeId]) => connected.has(nodeId))),
    groups: new Map([...graph.groups].filter(([groupId]) => groupIds.has(groupId))),
  }
}

export function buildNetworkGraph(groups: NetworkGroup[]) {
  const people = new Map<string, NetworkPerson>()
  const partners = new Map<string, string>()
  const memberships = new Map<string, Set<string>>()
  for (const group of groups) for (const person of group.members) {
    const ids = memberships.get(person.id) ?? new Set<string>()
    ids.add(group.id)
    memberships.set(person.id, ids)
  }
  for (const group of groups) {
    const leaders = dGroupLeaders(group)
    for (const leader of leaders) if (!people.has(leader.id)) people.set(leader.id, leader)
    for (const person of group.members) people.set(person.id, person)
    if (group.groupType !== "Couples") continue
    const present = new Set([...leaders.map((leader) => leader.id), ...group.members.map((person) => person.id)])
    const pairedLeaders = leaders.length === 2 ? leaders.map((leader, index) => ({ ...leader, spouseId: leaders[1 - index].id })) : []
    for (const person of [...pairedLeaders, ...group.members]) {
      if (person.spouseId && person.spouseId !== person.id && present.has(person.spouseId)
        && (pairedLeaders.some((leader) => leader.id === person.id)
          || (memberships.get(person.id)?.size === memberships.get(person.spouseId)?.size
            && [...memberships.get(person.id)!].every((id) => memberships.get(person.spouseId!)?.has(id))))
        && (!partners.has(person.id) || partners.get(person.id) === person.spouseId)
        && (!partners.has(person.spouseId) || partners.get(person.spouseId) === person.id)) {
        partners.set(person.id, person.spouseId)
        partners.set(person.spouseId, person.id)
      }
    }
  }
  const nodes = new Map<string, NetworkNode>()
  const personNodes = new Map<string, string>()
  for (const person of people.values()) {
    const spouse = partners.get(person.id)
    const ids = spouse ? [person.id, spouse].sort() : [person.id]
    const id = JSON.stringify(ids)
    personNodes.set(person.id, id)
    if (nodes.has(id)) continue
    const members = ids.map((key) => people.get(key)!).filter(Boolean)
    nodes.set(id, { id, name: members.map(personName).join(" & "), people: members, leads: [], belongsTo: [] })
  }
  const edges: NetworkEdge[] = []
  const edgeKeys = new Set<string>()
  const groupsById = new Map(groups.map((group) => [group.id, group]))
  function addEdge(source: string, target: string, groupId: string, kind: NetworkEdge["kind"]) {
    if (source === target) return
    const id = JSON.stringify([source, target, groupId, kind])
    if (edgeKeys.has(id)) return
    edgeKeys.add(id)
    edges.push({ id, source, target, groupId, kind })
  }
  for (const group of groups) {
    const leaderId = personNodes.get(group.leader.id)!
    const leader = nodes.get(leaderId)!
    if (!leader.leads.some((led) => led.id === group.id)) leader.leads.push(group)
    for (const member of group.members) {
      const memberId = personNodes.get(member.id)!
      const node = nodes.get(memberId)!
      if (!node.belongsTo.some((item) => item.id === group.id)) node.belongsTo.push(group)
      addEdge(leaderId, memberId, group.id, "membership")
    }
    const parent = group.parentGroupId ? groupsById.get(group.parentGroupId) : null
    if (parent && !parent.members.some((member) => personNodes.get(member.id) === leaderId)) {
      addEdge(personNodes.get(parent.leader.id)!, leaderId, group.id, "accountability")
    }
    if (group.parentSatellite) {
      const id = `satellite:${group.parentSatellite}`
      if (!nodes.has(id)) nodes.set(id, { id, name: group.parentSatellite, satellite: group.parentSatellite, people: [], leads: [], belongsTo: [] })
      addEdge(id, leaderId, group.id, "accountability")
    }
  }
  return { nodes: [...nodes.values()], edges, personNodes, groups: groupsById }
}

/** A spanning forest places each person once; every real edge is still drawn. */
export function layoutNetworkScene(graph: NetworkGraph, mode: NetworkLayout): { nodes: PositionedNode[]; sectors: NetworkSector[] } {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const candidates = new Map<string, string[]>()
  const hasParent = new Set<string>()
  const edgeGroups = new Map<string, string>()
  function candidate(source: string, target: string, groupId: string) {
    if (source === target) return
    const children = candidates.get(source) ?? []
    if (!children.includes(target)) { children.push(target); edgeGroups.set(JSON.stringify([source, target]), groupId) }
    candidates.set(source, children)
    hasParent.add(target)
  }
  // A spanning forest chooses placement only. Every real connection is drawn,
  // including cross-links when spouses have different upward memberships.
  for (const kind of ["membership", "accountability"] as const) for (const edge of graph.edges) if (edge.kind === kind) {
    const parentGroup = graph.groups.get(edge.groupId)?.parentGroupId
    const groupId = kind === "accountability" && parentGroup && nodes.get(edge.source)?.leads.some((group) => group.id === parentGroup) ? parentGroup : edge.groupId
    candidate(edge.source, edge.target, groupId)
  }
  const children = new Map<string, string[]>()
  const parent = new Map<string, string>()
  const parentGroup = new Map<string, string>()
  const seen = new Set<string>()
  const order: string[] = []
  const roots: string[] = []
  // Iterative traversal supports deeply nested networks and malformed cycles.
  function traverse(id: string) {
    roots.push(id)
    const stack = [id]
    seen.add(id)
    while (stack.length) {
      const current = stack.pop()!
      order.push(current)
      const descendants: string[] = []
      for (const child of candidates.get(current) ?? []) {
        if (seen.has(child)) continue
        seen.add(child)
        parent.set(child, current)
        parentGroup.set(child, edgeGroups.get(JSON.stringify([current, child]))!)
        descendants.push(child)
      }
      children.set(current, descendants)
      for (let index = descendants.length - 1; index >= 0; index--) stack.push(descendants[index])
    }
  }
  for (const node of graph.nodes) if (!hasParent.has(node.id) && !seen.has(node.id)) traverse(node.id)
  for (const node of graph.nodes) if (!seen.has(node.id)) traverse(node.id)
  const weights = new Map<string, number>()
  const depths = new Map<string, number>()
  const slots = new Map<string, { groupId: string; children: string[] }[]>()
  for (const id of order) {
    const buckets = new Map(nodes.get(id)!.leads.map((group) => [group.id, [] as string[]]))
    for (const child of children.get(id) ?? []) {
      const groupId = parentGroup.get(child)!
      const list = buckets.get(groupId) ?? []
      list.push(child)
      buckets.set(groupId, list)
    }
    slots.set(id, [...buckets].map(([groupId, descendants]) => ({ groupId, children: descendants })))
  }
  for (const id of order) depths.set(id, parent.has(id) ? depths.get(parent.get(id)!)! + 1 : 0)
  const slotWeight = (slot: { children: string[] }) => Math.max(1, slot.children.reduce((sum, child) => sum + weights.get(child)!, 0))
  for (const id of [...order].reverse()) weights.set(id, Math.max(1, slots.get(id)!.reduce((sum, slot) => sum + slotWeight(slot), 0)))
  const points = new Map<string, Point & { angle: number }>()
  const sectors: NetworkSector[] = []
  const trees: { ids: string[]; width: number; height: number; minX: number; minY: number }[] = []
  for (const root of roots) {
    const treeOrder: string[] = []
    const stack = [root]
    while (stack.length) {
      const id = stack.pop()!
      treeOrder.push(id)
      for (const child of children.get(id) ?? []) stack.push(child)
    }
    if (mode === "radial") {
      const maxDepth = treeOrder.reduce((max, id) => Math.max(max, depths.get(id)!), 0)
      const step = Math.max(180, (weights.get(root)! * 44) / (Math.PI * 2 * Math.max(1, maxDepth)))
      const core = 60
      const maxLayer = treeOrder.reduce((max, id) => Math.max(max, depths.get(id)! + Number(slots.get(id)!.length > 0)), 1)
      const outerRadius = core + maxLayer * step
      const spans = new Map<string, [number, number]>([[root, [-Math.PI / 2, Math.PI * 1.5]]])
      for (const id of treeOrder) {
        const span = spans.get(id)!
        const angle = (span[0] + span[1]) / 2
        const depth = depths.get(id)!
        const radius = depth ? core + depth * step : 0
        points.set(id, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, angle })
        let cursor = span[0]
        for (const slot of slots.get(id)!) {
          const weight = slotWeight(slot)
          const end = cursor + (span[1] - span[0]) * weight / weights.get(id)!
          const middle = (cursor + end) / 2
          const innerRadius = core + depth * step
          const labelRadius = innerRadius + step * 0.78
          if (!nodes.get(id)!.satellite) sectors.push({
            id: JSON.stringify([root, id, slot.groupId]), groupId: slot.groupId, leaderId: id,
            center: { x: 0, y: 0 }, startAngle: cursor, endAngle: end,
            innerRadius, outerRadius: innerRadius + step, depth,
            label: { x: Math.cos(middle) * labelRadius, y: Math.sin(middle) * labelRadius },
          })
          let childCursor = cursor
          for (const child of slot.children) {
            const childEnd = childCursor + (end - cursor) * weights.get(child)! / weight
            spans.set(child, [childCursor, childEnd])
            // Continue terminal sectors to the outside, without inventing
            // another person, group, or generation in their empty outer space.
            if (!slots.get(child)!.length && innerRadius + step < outerRadius) sectors.push({
              id: JSON.stringify([root, id, slot.groupId, child]), groupId: slot.groupId, leaderId: id,
              center: { x: 0, y: 0 }, startAngle: childCursor, endAngle: childEnd,
              innerRadius: innerRadius + step, outerRadius, depth, label: null,
            })
            childCursor = childEnd
          }
          cursor = end
        }
      }
      // Sector bounds, not just person dots, determine packing and fit-to-view.
      trees.push({ ids: treeOrder, width: outerRadius * 2 + 160, height: outerRadius * 2 + 100, minX: -outerRadius, minY: -outerRadius })
      continue
    } else {
      let cursor = 0
      for (const id of [...treeOrder].reverse()) {
        const descendants = children.get(id) ?? []
        const breadth = descendants.length ? (points.get(descendants[0])!.x + points.get(descendants[descendants.length - 1])!.x) / 2 : cursor++ * 84
        points.set(id, { x: breadth, y: depths.get(id)! * 180, angle: 0 })
      }
      if (mode === "horizontal") for (const id of treeOrder) { const point = points.get(id)!; const x = point.x; point.x = point.y; point.y = x }
    }
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity
    for (const id of treeOrder) {
      const point = points.get(id)!
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x)
      minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y)
    }
    // Isolated leaders need room for a name, not a whole empty radial ring.
    trees.push({ ids: treeOrder, width: Math.max(200, maxX - minX + 160), height: Math.max(120, maxY - minY + 100), minX, minY })
  }
  // Pack independent trees into shelves near a square. A single row made the
  // fit-to-screen zoom collapse sparse real-world networks into a strip.
  trees.sort((a, b) => b.height - a.height || b.width - a.width)
  const area = trees.reduce((sum, tree) => sum + tree.width * tree.height, 0)
  const targetWidth = Math.max(Math.sqrt(area * 1.4), trees.reduce((max, tree) => Math.max(max, tree.width), 200))
  let x = 0; let y = 0; let shelfHeight = 0
  for (const tree of trees) {
    if (x > 0 && x + tree.width > targetWidth) { x = 0; y += shelfHeight + 40; shelfHeight = 0 }
    const dx = x + 80 - tree.minX
    const dy = y + 50 - tree.minY
    const treeIds = new Set(tree.ids)
    for (const sector of sectors) if (treeIds.has(sector.leaderId)) {
      sector.center.x += dx; sector.center.y += dy
      if (sector.label) { sector.label.x += dx; sector.label.y += dy }
    }
    for (const id of tree.ids) {
      const point = points.get(id)!
      point.x += dx
      point.y += dy
    }
    x += tree.width + 40
    shelfHeight = Math.max(shelfHeight, tree.height)
  }
  return { nodes: graph.nodes.map((node) => ({ ...node, ...points.get(node.id)!, depth: depths.get(node.id)!, parentId: parent.get(node.id) ?? null })), sectors }
}

export function layoutNetwork(graph: NetworkGraph, mode: NetworkLayout): PositionedNode[] {
  return layoutNetworkScene(graph, mode).nodes
}

export function networkEdgePath(a: Point, b: Point, mode: NetworkLayout, kind: NetworkEdge["kind"] = "membership") {
  if (mode === "radial") {
    if (kind === "accountability") return `M${a.x},${a.y}Q${(a.x + b.x) / 2 + (b.y - a.y) * 0.12},${(a.y + b.y) / 2 - (b.x - a.x) * 0.12} ${b.x},${b.y}`
    return `M${a.x},${a.y}L${b.x},${b.y}`
  }
  if (mode === "topdown") { const mid = (a.y + b.y) / 2; return `M${a.x},${a.y}C${a.x},${mid} ${b.x},${mid} ${b.x},${b.y}` }
  const mid = (a.x + b.x) / 2
  return `M${a.x},${a.y}C${mid},${a.y} ${mid},${b.y} ${b.x},${b.y}`
}

/** Two arc segments also support a full 360-degree annulus without a seam. */
export function networkSectorPath(sector: NetworkSector): string {
  const { center, innerRadius: inner, outerRadius: outer, startAngle: start, endAngle: end } = sector
  const point = (radius: number, angle: number) => `${center.x + Math.cos(angle) * radius},${center.y + Math.sin(angle) * radius}`
  const mid = (start + end) / 2
  const arc = (radius: number, a: number, b: number, sweep: number) => `A${radius},${radius} 0 ${Math.abs(b - a) > Math.PI ? 1 : 0} ${sweep} ${point(radius, b)}`
  if (end - start >= Math.PI * 2 - 1e-9) return `M${point(outer, start)}${arc(outer, start, mid, 1)}${arc(outer, mid, end, 1)}ZM${point(inner, end)}${arc(inner, end, mid, 0)}${arc(inner, mid, start, 0)}Z`
  return `M${point(outer, start)}${arc(outer, start, mid, 1)}${arc(outer, mid, end, 1)}L${point(inner, end)}${arc(inner, end, mid, 0)}${arc(inner, mid, start, 0)}Z`
}

/** Stable across filtering and ordering; the same group keeps its color. */
export function networkGroupColor(groupId: string): number {
  let hash = 0
  for (const char of groupId) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0
  return (hash >>> 0) % 6
}
