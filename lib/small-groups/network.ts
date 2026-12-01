/** Client-safe person graph. Membership and group accountability remain distinct. */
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
export const personName = (person: NetworkPerson) => `${person.firstName} ${person.lastName}`

export function buildNetworkGraph(groups: NetworkGroup[]) {
  const people = new Map<string, NetworkPerson>()
  const partners = new Map<string, string>()
  for (const group of groups) {
    if (!people.has(group.leader.id)) people.set(group.leader.id, group.leader)
    for (const person of group.members) people.set(person.id, person)
    if (group.groupType !== "Couples") continue
    const present = new Set([group.leader.id, ...group.members.map((person) => person.id)])
    for (const person of group.members) {
      if (person.spouseId && person.spouseId !== person.id && present.has(person.spouseId)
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
    leader.leads.push(group)
    for (const member of group.members) {
      const memberId = personNodes.get(member.id)!
      const node = nodes.get(memberId)!
      if (!node.belongsTo.some((item) => item.id === group.id)) node.belongsTo.push(group)
      addEdge(leaderId, memberId, group.id, "membership")
    }
    const parent = group.parentGroupId ? groupsById.get(group.parentGroupId) : null
    if (parent && !parent.members.some((member) => member.id === group.leader.id)) {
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
export function layoutNetwork(graph: NetworkGraph, mode: NetworkLayout): PositionedNode[] {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const candidates = new Map<string, string[]>()
  const hasParent = new Set<string>()
  for (const edge of graph.edges) {
    const children = candidates.get(edge.source) ?? []
    if (!children.includes(edge.target)) children.push(edge.target)
    candidates.set(edge.source, children)
    hasParent.add(edge.target)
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
  if (mode === "radial") {
    let center = 0
    for (const root of roots) {
      const treeOrder: string[] = []
      const stack = [root]
      while (stack.length) { const id = stack.pop()!; treeOrder.push(id); for (const child of children.get(id) ?? []) stack.push(child) }
      const maxDepth = treeOrder.reduce((max, id) => Math.max(max, depths.get(id)!), 0)
      // Space the outer ring by leaf count, rather than squeezing large trees into a fixed radius.
      const step = Math.max(120, (weights.get(root)! * 32) / (Math.PI * 2 * Math.max(1, maxDepth)))
      const radius = Math.max(120, maxDepth * step)
      const cx = center + radius
      const spans = new Map<string, [number, number]>([[root, [0, Math.PI * 2]]])
      for (const id of treeOrder) {
        const span = spans.get(id)
        if (!span) continue
        const angle = (span[0] + span[1]) / 2 - Math.PI / 2
        const depth = depths.get(id)!
        points.set(id, { x: cx + Math.cos(angle) * depth * step, y: Math.sin(angle) * depth * step, angle })
        let cursor = span[0]
        for (const child of children.get(id) ?? []) { const end = cursor + (span[1] - span[0]) * weights.get(child)! / weights.get(id)!; spans.set(child, [cursor, end]); cursor = end }
      }
      center += radius * 2 + 180
    }
  } else {
    let cursor = 0
    for (const id of [...order].reverse()) {
      const descendants = children.get(id) ?? []
      const breadth = descendants.length ? (points.get(descendants[0])!.x + points.get(descendants[descendants.length - 1])!.x) / 2 : cursor++ * 72
      points.set(id, { x: breadth, y: depths.get(id)! * 180, angle: 0 })
    }
    if (mode === "horizontal") for (const point of points.values()) { const x = point.x; point.x = point.y; point.y = x }
  }
  return graph.nodes.map((node) => ({ ...nodes.get(node.id)!, ...points.get(node.id)!, depth: depths.get(node.id)!, parentId: parent.get(node.id) ?? null }))
}

export function networkEdgePath(a: Point, b: Point, mode: NetworkLayout) {
  if (mode === "radial") return `M${a.x},${a.y}L${b.x},${b.y}`
  if (mode === "topdown") { const mid = (a.y + b.y) / 2; return `M${a.x},${a.y}C${a.x},${mid} ${b.x},${mid} ${b.x},${b.y}` }
  const mid = (a.x + b.x) / 2
  return `M${a.x},${a.y}C${mid},${a.y} ${mid},${b.y} ${b.x},${b.y}`
}
