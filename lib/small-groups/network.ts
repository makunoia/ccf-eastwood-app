import { dGroupLeaders } from "./leadership"

/** Client-safe network. Unmarked group junctions keep each roster on its own branch. */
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
  group?: NetworkGroup
  satellite?: string
}
export type NetworkEdge = {
  id: string
  source: string
  target: string
  groupId: string
  kind: "leadership" | "membership" | "accountability"
}
export type NetworkGraph = ReturnType<typeof buildNetworkGraph>
export type NetworkLayout = "radial" | "topdown" | "horizontal"
export type Point = { x: number; y: number }
export type PositionedNode = NetworkNode & Point & { depth: number; angle: number; parentId: string | null }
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
  const groupIds = new Set(nodes.flatMap((node) => node.group ? [node.group.id] : [...node.leads, ...node.belongsTo].map((group) => group.id)))
  return {
    ...graph,
    nodes,
    personNodes: new Map([...graph.personNodes].filter(([, nodeId]) => connected.has(nodeId))),
    groupNodes: new Map([...graph.groupNodes].filter(([, nodeId]) => connected.has(nodeId))),
    groups: new Map([...graph.groups].filter(([groupId]) => groupIds.has(groupId))),
  }
}

export function buildNetworkGraph(groups: NetworkGroup[]) {
  const people = new Map<string, NetworkPerson>()
  const partners = new Map<string, string>()
  const leaderIds = new Set(groups.flatMap((group) => dGroupLeaders(group).map((leader) => leader.id)))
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
    for (const person of group.members) {
      if (person.spouseId && person.spouseId !== person.id && present.has(person.spouseId)
        // Leaders keep their own identities, and pairing must never imply a
        // spouse belongs to the other person's Regular group.
        && !leaderIds.has(person.id) && !leaderIds.has(person.spouseId)
        && memberships.get(person.id)?.size === memberships.get(person.spouseId)?.size
        && [...memberships.get(person.id)!].every((id) => memberships.get(person.spouseId!)?.has(id))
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
  const groupNodes = new Map(groups.map((group) => [group.id, `group:${group.id}`]))
  for (const group of groups) {
    const id = groupNodes.get(group.id)!
    nodes.set(id, { id, name: group.name, people: [], leads: [], belongsTo: [], group })
  }
  function addEdge(source: string, target: string, groupId: string, kind: NetworkEdge["kind"]) {
    if (source === target) return
    const id = JSON.stringify([source, target, groupId, kind])
    if (edgeKeys.has(id)) return
    edgeKeys.add(id)
    edges.push({ id, source, target, groupId, kind })
  }
  for (const group of groups) {
    const groupId = groupNodes.get(group.id)!
    const leaders = dGroupLeaders(group)
    for (const leader of leaders) {
      const leaderId = personNodes.get(leader.id)!
      nodes.get(leaderId)!.leads.push(group)
      addEdge(leaderId, groupId, group.id, "leadership")
    }
    for (const member of group.members) {
      const memberId = personNodes.get(member.id)!
      const node = nodes.get(memberId)!
      if (!node.belongsTo.some((item) => item.id === group.id)) node.belongsTo.push(group)
      // Leadership and belonging are retained separately without a two-edge
      // loop at every leader who is on their own group's roster.
      if (!leaders.some((leader) => leader.id === member.id)) addEdge(groupId, memberId, group.id, "membership")
    }
    const parent = group.parentGroupId ? groupsById.get(group.parentGroupId) : null
    if (parent) addEdge(groupNodes.get(parent.id)!, groupId, group.id, "accountability")
    if (group.parentSatellite) {
      const id = `satellite:${group.parentSatellite}`
      if (!nodes.has(id)) nodes.set(id, { id, name: group.parentSatellite, satellite: group.parentSatellite, people: [], leads: [], belongsTo: [] })
      addEdge(id, groupId, group.id, "accountability")
    }
  }
  return { nodes: [...nodes.values()], edges, personNodes, groupNodes, groups: groupsById }
}

/** A spanning forest places each person once; every real edge is still drawn. */
export function layoutNetwork(graph: NetworkGraph, mode: NetworkLayout): PositionedNode[] {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const candidates = new Map<string, string[]>()
  const hasParent = new Set<string>()
  function candidate(source: string, target: string) {
    if (source === target) return
    const children = candidates.get(source) ?? []
    if (!children.includes(target)) children.push(target)
    candidates.set(source, children)
    hasParent.add(target)
  }
  // Use one leader to place a shared group, drawing both real leadership edges.
  // An otherwise unanchored co-leader stays near their shared branch rather
  // than being packed into a separate disconnected tree.
  for (const edge of graph.edges) {
    if (edge.kind === "membership") candidate(edge.source, edge.target)
    if (edge.kind === "leadership" && nodes.get(edge.target)?.group?.leader.id === nodes.get(edge.source)?.people[0]?.id) candidate(edge.source, edge.target)
  }
  for (const edge of graph.edges) if (edge.kind === "leadership" && !hasParent.has(edge.source)
    && nodes.get(edge.target)?.group?.leader.id !== nodes.get(edge.source)?.people[0]?.id) candidate(edge.target, edge.source)
  for (const edge of graph.edges) if (edge.kind === "accountability") {
    const group = nodes.get(edge.target)?.group
    const leaderId = group ? graph.personNodes.get(group.leader.id) : null
    if (leaderId && !hasParent.has(leaderId)) candidate(edge.source, leaderId)
  }
  const children = new Map<string, string[]>()
  const parent = new Map<string, string>()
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
  for (const id of order) depths.set(id, parent.has(id) ? depths.get(parent.get(id)!)! + 1 : 0)
  for (const id of [...order].reverse()) weights.set(id, Math.max(1, (children.get(id) ?? []).reduce((sum, child) => sum + weights.get(child)!, 0)))
  const points = new Map<string, Point & { angle: number }>()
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
      const step = Math.max(120, (weights.get(root)! * 40) / (Math.PI * 2 * Math.max(1, maxDepth)))
      const spans = new Map<string, [number, number]>([[root, [0, Math.PI * 2]]])
      for (const id of treeOrder) {
        const span = spans.get(id)!
        const angle = (span[0] + span[1]) / 2 - Math.PI / 2
        const depth = depths.get(id)!
        points.set(id, { x: Math.cos(angle) * depth * step, y: Math.sin(angle) * depth * step, angle })
        let cursor = span[0]
        for (const child of children.get(id) ?? []) {
          const end = cursor + (span[1] - span[0]) * weights.get(child)! / weights.get(id)!
          spans.set(child, [cursor, end])
          cursor = end
        }
      }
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
    for (const id of tree.ids) {
      const point = points.get(id)!
      point.x += x + 80 - tree.minX
      point.y += y + 50 - tree.minY
    }
    x += tree.width + 40
    shelfHeight = Math.max(shelfHeight, tree.height)
  }
  return graph.nodes.map((node) => ({ ...nodes.get(node.id)!, ...points.get(node.id)!, depth: depths.get(node.id)!, parentId: parent.get(node.id) ?? null }))
}

export function networkEdgePath(a: Point, b: Point, mode: NetworkLayout, kind: NetworkEdge["kind"] = "membership") {
  if (mode === "radial") {
    if (kind === "leadership") return `M${a.x},${a.y}Q${(a.x + b.x) / 2 + (b.y - a.y) * 0.12},${(a.y + b.y) / 2 - (b.x - a.x) * 0.12} ${b.x},${b.y}`
    return `M${a.x},${a.y}L${b.x},${b.y}`
  }
  if (mode === "topdown") { const mid = (a.y + b.y) / 2; return `M${a.x},${a.y}C${a.x},${mid} ${b.x},${mid} ${b.x},${b.y}` }
  const mid = (a.x + b.x) / 2
  return `M${a.x},${a.y}C${mid},${a.y} ${mid},${b.y} ${b.x},${b.y}`
}
