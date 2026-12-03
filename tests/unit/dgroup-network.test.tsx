// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { StrictMode } from "react"
import NetworkCanvas from "@/app/(dashboard)/small-groups/dgroup-network-canvas"
import { buildNetworkGraph, connectedNetworkGroups, withoutIsolatedNetworkNodes, layoutNetwork, networkNodeHighlight, type NetworkGroup } from "@/lib/small-groups/network"
import { pickNetworkLabels } from "@/lib/small-groups/network-labels"
import { disconnectedDGroupNetwork } from "@/tests/fixtures/dgroup-network"
import { dGroupLeaders, isDGroupLeader } from "@/lib/small-groups/leadership"

const person = (id: string, firstName: string, spouseId: string | null = null) => ({ id, firstName, lastName: "Person", spouseId, groupStatus: "Member" })
const groups: NetworkGroup[] = [
  { id: "parent", name: "Parent", parentGroupId: null, parentSatellite: null, groupType: "Couples", status: "Active", leader: person("leader", "Leader"), coLeader: person("spouse", "Spouse"), members: [person("leader", "Leader", "spouse"), person("spouse", "Spouse", "leader"), person("member", "Member")] },
  { id: "child", name: "Child", parentGroupId: "parent", parentSatellite: null, groupType: "Regular", status: "Active", leader: person("member", "Member"), members: [person("new", "New")] },
  { id: "missing", name: "Missing leader group", parentGroupId: "parent", parentSatellite: null, groupType: "Regular", status: "Active", leader: person("absent", "Absent"), members: [] },
]

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0))
  vi.stubGlobal("cancelAnimationFrame", clearTimeout)
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe("person network graph", () => {
  it("identifies linked groups while excluding standalone groups even with a roster", () => {
    const standalone: NetworkGroup = { ...groups[1], id: "standalone", parentGroupId: null, leader: person("solo", "Solo"), members: [person("solo-member", "Solo member")] }
    const satellite: NetworkGroup = { ...standalone, id: "satellite", leader: person("external", "External"), parentSatellite: "CCF Ortigas" }
    expect(connectedNetworkGroups([...groups, standalone, satellite]).map((group) => group.id)).toEqual(["parent", "child", "missing", "satellite"])
    expect(connectedNetworkGroups([{ ...groups[0], members: [person("leader", "Leader")] }])).toEqual([])
  })

  it("recognizes a leader's membership even without an explicit parentGroupId", () => {
    expect(connectedNetworkGroups([groups[0], { ...groups[1], parentGroupId: null }]).map((group) => group.id)).toEqual(["parent", "child"])
  })

  it("can hide isolated dots without removing valid standalone trees", () => {
    const isolated = { ...groups[1], id: "isolated", parentGroupId: null, leader: person("alone", "Alone"), members: [] }
    const tree = { ...isolated, id: "tree", leader: person("tree-leader", "Tree leader"), members: [person("tree-member", "Tree member")] }
    const graph = withoutIsolatedNetworkNodes(buildNetworkGraph([...groups, isolated, tree]))
    expect(graph.nodes.some((node) => node.name === "Alone Person")).toBe(false)
    expect(graph.nodes.some((node) => node.name === "Tree leader Person")).toBe(true)
    expect(graph.nodes.some((node) => node.name === "Tree member Person")).toBe(true)
  })
  it("packs the reported sparse 161-person, 516-group network in two dimensions", () => {
    const graph = buildNetworkGraph(disconnectedDGroupNetwork())
    expect(graph.nodes).toHaveLength(161)
    for (const mode of ["radial", "topdown", "horizontal"] as const) {
      const nodes = layoutNetwork(graph, mode)
      const width = Math.max(...nodes.map((node) => node.x)) - Math.min(...nodes.map((node) => node.x))
      const height = Math.max(...nodes.map((node) => node.y)) - Math.min(...nodes.map((node) => node.y))
      expect(width / height).toBeLessThan(3)
      expect(height / width).toBeLessThan(3)
      expect(new Set(nodes.filter((node) => node.depth === 0).map((node) => node.y)).size).toBeGreaterThan(1)
    }
  })
  it("shows one node per identity and joins verified couples including a leader", () => {
    const graph = buildNetworkGraph(groups)
    expect(graph.nodes).toHaveLength(4)
    const couple = graph.nodes.find((node) => node.people.length === 2)!
    expect(couple.people.map((p) => p.id)).toEqual(["leader", "spouse"])
    expect(couple.leads.map((g) => g.id)).toEqual(["parent"])
    const member = graph.personNodes.get("member")!
    expect(graph.edges).toContainEqual(expect.objectContaining({ source: couple.id, target: member, kind: "membership" }))
    expect(graph.edges).toContainEqual(expect.objectContaining({ source: member, target: graph.personNodes.get("new"), kind: "membership" }))
    expect(graph.edges).toContainEqual(expect.objectContaining({ target: graph.personNodes.get("absent"), kind: "accountability" }))
  })

  it("never invents a spouse or merges unpaired members of a regular group", () => {
    const input = [{ ...groups[0], groupType: "Regular" as const }, { ...groups[1], members: [person("new", "New", "not-present")] }]
    const graph = buildNetworkGraph(input)
    expect(graph.nodes.every((node) => node.people.length === 1)).toBe(true)
  })

  it("shows both Couples leaders even when neither is on their own roster", () => {
    const group = { ...groups[0], members: [person("member", "Member")] }
    const graph = buildNetworkGraph([group])
    const couple = graph.nodes.find((node) => node.people.length === 2)!
    expect(couple.people.map((p) => p.id)).toEqual(["leader", "spouse"])
    expect(couple.leads).toEqual([group])
    expect(couple.belongsTo).toEqual([])
    expect(graph.edges).toHaveLength(1)
    expect(isDGroupLeader(group, "spouse")).toBe(true)
    expect(dGroupLeaders({ ...group, groupType: "Regular" }).map((p) => p.id)).toEqual(["leader"])
  })

  it("keeps a couples group connected through only the co-leader's upstream membership", () => {
    const parent = { ...groups[1], id: "upstream", parentGroupId: null, members: [person("spouse", "Spouse")] }
    const couple = { ...groups[0], members: [] }
    expect(connectedNetworkGroups([parent, couple])).toEqual([parent, couple])
    const graph = buildNetworkGraph([parent, { ...couple, parentGroupId: parent.id }])
    expect(graph.edges).toHaveLength(1)
    expect(graph.edges[0]).toMatchObject({ source: graph.personNodes.get("member"), target: graph.personNodes.get("leader"), kind: "membership" })
  })

  it("keeps each spouse's Regular leadership distinct within a paired node", () => {
    const regular = { ...groups[1], leader: person("spouse", "Spouse") }
    const graph = buildNetworkGraph([groups[0], regular])
    const couple = graph.nodes.find((node) => node.people.length === 2)!
    expect(couple.leads.map((group) => group.id)).toEqual(["parent", "child"])
    expect(dGroupLeaders(regular).map((leader) => leader.id)).toEqual(["spouse"])
    expect(isDGroupLeader(regular, "leader")).toBe(false)
  })

  it("keeps multiple groups led by the same person on one node", () => {
    const graph = buildNetworkGraph([...groups, { ...groups[1], id: "second", name: "Second", members: [person("other", "Other")] }])
    expect(graph.nodes.find((node) => node.people.some((p) => p.id === "member"))?.leads.map((g) => g.name)).toEqual(["Child", "Second"])
    expect(graph.nodes.filter((node) => node.people.some((p) => p.id === "member"))).toHaveLength(1)
  })

  it("keeps groups sharing a leader visible without requiring a parent link", () => {
    const shared = { ...groups[0], members: [] }
    const regular = { ...groups[1], parentGroupId: null, leader: shared.coLeader!, members: [] }
    expect(connectedNetworkGroups([shared, regular])).toEqual([shared, regular])
  })

  it("does not give an ordinary member their spouse's different memberships", () => {
    const shared = { ...groups[0], members: [person("a", "Alex", "b"), person("b", "Bea", "a")] }
    const regular = { ...groups[1], members: [person("a", "Alex")] }
    const graph = buildNetworkGraph([shared, regular])
    expect(graph.personNodes.get("a")).not.toBe(graph.personNodes.get("b"))
    expect(graph.nodes.find((node) => node.id === graph.personNodes.get("b"))?.belongsTo.map((group) => group.id)).toEqual(["parent"])
  })

  it("places disconnected satellites and cyclic data once in all three layouts", () => {
    const graph = buildNetworkGraph([...groups, { ...groups[1], id: "external", parentGroupId: null, parentSatellite: "Other CCF", leader: person("outside", "Outside") }, { ...groups[0], id: "loop", leader: person("cycle", "Cycle"), members: [person("cycle2", "Cycle2")] }, { ...groups[0], id: "loop2", leader: person("cycle2", "Cycle2"), members: [person("cycle", "Cycle")] }])
    for (const mode of ["radial", "topdown", "horizontal"] as const) {
      const nodes = layoutNetwork(graph, mode)
      expect(nodes).toHaveLength(graph.nodes.length)
      expect(new Set(nodes.map((node) => node.id)).size).toBe(graph.nodes.length)
      expect(nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(true)
    }
  })

  it("lays out deeply nested networks without recursive traversal", () => {
    const deep: NetworkGroup[] = Array.from({ length: 2000 }, (_, index) => ({
      ...groups[1], id: `g${index}`, parentGroupId: index ? `g${index - 1}` : null,
      leader: person(`p${index}`, `Leader ${index}`), members: [person(`p${index + 1}`, `Member ${index + 1}`)],
    }))
    const graph = buildNetworkGraph(deep)
    const nodes = layoutNetwork(graph, "radial")
    expect(nodes).toHaveLength(2001)
    expect(nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(true)
  })
})

describe("membership-scoped node highlighting", () => {
  function fixture() {
    const middle = person("middle", "Middle")
    const upstream: NetworkGroup = { ...groups[1], id: "upstream", parentGroupId: null, leader: person("root", "Root"), members: [middle, person("peer", "Peer")] }
    const a: NetworkGroup = { ...groups[1], id: "a", parentGroupId: "upstream", leader: middle, members: [person("a1", "Alex"), person("a2", "Anne")] }
    const b: NetworkGroup = { ...a, id: "b", members: [person("b1", "Bea")] }
    return [upstream, a, b]
  }

  it("highlights a member's leader and fellow members, not the leader's other DGroups", () => {
    const graph = buildNetworkGraph(fixture())
    const result = networkNodeHighlight(graph, graph.personNodes.get("a1")!)!
    expect(result.groupIds).toEqual(new Set(["a"]))
    expect(result.nodeIds).toEqual(new Set(["a1", "a2", "middle"].map((id) => graph.personNodes.get(id))))
    expect(graph.edges.filter((edge) => result.edgeIds.has(edge.id)).map((edge) => edge.groupId)).toEqual(["a", "a"])
  })

  it("uses a leader's own membership instead of all their downlines", () => {
    const graph = buildNetworkGraph(fixture())
    const result = networkNodeHighlight(graph, graph.personNodes.get("middle")!)!
    expect(result.groupIds).toEqual(new Set(["upstream"]))
    expect(result.nodeIds).toEqual(new Set(["root", "middle", "peer"].map((id) => graph.personNodes.get(id))))
    expect(graph.edges.filter((edge) => result.edgeIds.has(edge.id)).every((edge) => edge.groupId === "upstream")).toBe(true)
  })

  it("does not guess a cohort for a multi-group leader without a membership", () => {
    const input = fixture()
    input[0] = { ...input[0], members: [person("peer", "Peer")] }
    const graph = buildNetworkGraph(input)
    const result = networkNodeHighlight(graph, graph.personNodes.get("middle")!)!
    expect(result.groupIds.size).toBe(0)
    expect(result.edgeIds.size).toBe(0)
    expect(result.nodeIds).toEqual(new Set([graph.personNodes.get("middle")]))
  })

  it("can highlight a single unambiguous led group when no membership is recorded", () => {
    const graph = buildNetworkGraph(fixture())
    expect(networkNodeHighlight(graph, graph.personNodes.get("root")!)?.groupIds).toEqual(new Set(["upstream"]))
  })

  it("keeps parallel connections distinct even when both endpoints are highlighted", () => {
    const root = person("root", "Root")
    const x = person("x", "X")
    const y = person("y", "Y")
    const a = { ...groups[1], id: "a", parentGroupId: null, leader: root, members: [x, person("a1", "Alex")] }
    const b = { ...a, id: "b", members: [y, person("b1", "Bea")] }
    const own = { ...groups[0], id: "own", leader: x, coLeader: y, members: [person("own1", "Downline")] }
    const graph = buildNetworkGraph([a, b, own])
    const result = networkNodeHighlight(graph, graph.personNodes.get("a1")!)!
    const other = graph.edges.find((edge) => edge.groupId === "b" && edge.target === graph.personNodes.get("x"))!
    expect(result.nodeIds.has(other.source)).toBe(true)
    expect(result.nodeIds.has(other.target)).toBe(true)
    expect(result.edgeIds.has(other.id)).toBe(false)
    const pair = networkNodeHighlight(graph, graph.personNodes.get("x")!)!
    expect(pair.groupIds).toEqual(new Set(["a", "b"]))
    expect(pair.nodeIds.has(graph.personNodes.get("own1")!)).toBe(false)
  })

  it("does not turn group accountability into membership", () => {
    const graph = buildNetworkGraph(fixture())
    graph.edges.push({ id: "accountability", source: graph.personNodes.get("root")!, target: graph.personNodes.get("peer")!, groupId: "upstream", kind: "accountability" })
    expect(networkNodeHighlight(graph, graph.personNodes.get("middle")!)?.edgeIds.has("accountability")).toBe(false)
  })

  it("clears the highlight for absent or invalid subjects", () => {
    const graph = buildNetworkGraph(groups)
    expect(networkNodeHighlight(graph, null)).toBeNull()
    expect(networkNodeHighlight(graph, "missing-id")).toBeNull()
  })
})

describe("network labels", () => {
  it("suppresses overlapping names and gives selection precedence", () => {
    const visible = pickNetworkLabels([
      { id: "ordinary", left: 0, top: 0, width: 150, height: 18, priority: 0 },
      { id: "selected", left: 60, top: 0, width: 170, height: 18, priority: 100 },
      { id: "separate", left: 0, top: 30, width: 150, height: 18, priority: 0 },
    ])
    expect([...visible]).toEqual(["selected", "separate"])
  })

  it("reveals names when zooming gives them enough screen space", () => {
    const labels = [0, 1, 2].map((index) => ({ id: String(index), left: index * 20, top: 0, width: 90, height: 18, priority: 0 }))
    expect(pickNetworkLabels(labels).size).toBe(1)
    expect(pickNetworkLabels(labels.map((label) => ({ ...label, left: label.left * 6 }))).size).toBe(3)
  })
})

describe("network explorer", () => {
  it("renders only people and their direct lines, without group surfaces or extra labels", () => {
    const input = disconnectedDGroupNetwork()
    const { container } = render(<NetworkCanvas groups={input} />)
    const viewport = container.querySelector('svg[aria-label="Interactive DGroup network"]')!
    const graph = buildNetworkGraph(input)
    expect(viewport.querySelectorAll("[data-network-node]")).toHaveLength(graph.nodes.length)
    expect(viewport.querySelectorAll("path")).toHaveLength(graph.edges.length)
    expect(viewport.querySelector("[data-network-group], [data-sector-center], [data-node-kind='group'], rect")).toBeNull()
    expect(viewport.querySelectorAll(":scope > g > circle")).toHaveLength(0)
    expect(viewport.querySelectorAll("text").length).toBeLessThan(graph.nodes.length)
  })

  it("uses the same membership highlight for pointer hover and keyboard focus", () => {
    const { container } = render(<NetworkCanvas groups={groups} />)
    const memberLeader = screen.getByRole("button", { name: /View Member Person,/ })
    fireEvent.mouseEnter(memberLeader)
    expect(container.querySelector('path[data-group-id="parent"]')?.getAttribute("data-edge-highlighted")).toBe("true")
    expect(container.querySelector('path[data-group-id="child"]')?.getAttribute("data-edge-highlighted")).toBe("false")
    expect(screen.getByRole("button", { name: "View New Person" }).getAttribute("data-node-highlighted")).toBe("false")
    fireEvent.mouseLeave(memberLeader)
    fireEvent.focus(memberLeader)
    expect(container.querySelector('path[data-group-id="parent"]')?.getAttribute("data-edge-highlighted")).toBe("true")
    fireEvent.blur(memberLeader)
    expect(container.querySelectorAll('[data-edge-highlighted="true"]')).toHaveLength(0)
  })

  it("reuses persistent leader-label widths during repeated hovers", () => {
    const { container } = render(<NetworkCanvas groups={groups} />)
    const measure = vi.fn().mockReturnValue(100)
    for (const label of container.querySelectorAll("svg text")) Object.defineProperty(label, "getComputedTextLength", { value: measure, configurable: true })
    const middle = screen.getByRole("button", { name: /View Member Person,/ })
    const couple = screen.getByRole("button", { name: /View Leader Person & Spouse Person/ })
    for (let count = 0; count < 4; count++) {
      fireEvent.mouseEnter(middle)
      fireEvent.mouseLeave(middle)
      fireEvent.mouseEnter(couple)
      fireEvent.mouseLeave(couple)
    }
    expect(measure).not.toHaveBeenCalled()
  })

  it("keeps community wording in person details", () => {
    render(<NetworkCanvas groups={groups} />)
    fireEvent.keyDown(screen.getByRole("button", { name: /View Member Person,/ }), { key: "Enter" })
    const panel = screen.getByRole("complementary", { name: "Person details" })
    expect(within(panel).getByText("Connected through")).toBeTruthy()
    expect(within(panel).queryByText("Reports to")).toBeNull()
  })
  it("hides standalone groups by default and can show their members without isolated dots", () => {
    const isolated: NetworkGroup = { ...groups[1], id: "isolated", parentGroupId: null, leader: person("alone", "Alone"), members: [] }
    const standalone: NetworkGroup = { ...isolated, id: "standalone", leader: person("solo", "Solo"), members: [person("solo-member", "Solo member")] }
    render(<NetworkCanvas groups={[...groups, isolated, standalone]} />)
    expect(screen.queryByRole("button", { name: /View Solo Person/ })).toBeNull()
    expect(screen.getByRole("status").textContent).toBe("2 DGroups hidden")
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Network visibility" }), { key: "Enter" })
    fireEvent.click(screen.getByRole("option", { name: "Hide isolated dots only" }))
    expect(screen.getByRole("button", { name: /View Solo Person/ })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /View Alone Person/ })).toBeNull()
    expect(screen.getByRole("status").textContent).toBe("1 DGroup hidden")
  })

  it("explains an empty connected view and provides one-click access to all groups", () => {
    const isolated: NetworkGroup = { ...groups[1], id: "isolated", parentGroupId: null, leader: person("alone", "Alone"), members: [] }
    render(<NetworkCanvas groups={[isolated]} />)
    expect(screen.getByText("No DGroups are linked to another DGroup or satellite yet.")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Show all DGroups" }))
    expect(screen.getByRole("button", { name: /View Alone Person/ })).toBeTruthy()
    expect(screen.queryByText("No DGroups are linked to another DGroup or satellite yet.")).toBeNull()
  })
  it("selects circular person nodes and exposes real groups and profiles", () => {
    render(<NetworkCanvas groups={groups} />)
    expect(screen.getByRole("button", { name: /View Leader Person & Spouse Person/ }).tagName.toLowerCase()).toBe("g")
    fireEvent.keyDown(screen.getByRole("button", { name: /View Leader Person & Spouse Person/ }), { key: "Enter" })
    const panel = screen.getByRole("complementary", { name: "Person details" })
    expect(within(panel).getAllByRole("link", { name: "Parent" })[0].getAttribute("href")).toBe("/small-groups/parent")
    expect(within(panel).getByRole("link", { name: "Open Spouse Person’s profile" })).toBeTruthy()
    expect(within(panel).getByText(/Spouses lead Couples DGroups together/)).toBeTruthy()
  })

  it("counts both spouses as leaders, fills both dots, and names both in group details", () => {
    render(<NetworkCanvas groups={[{ ...groups[0], parentSatellite: "CCF Ortigas", members: [person("member", "Member")] }]} />)
    expect(screen.getByText("2 leaders")).toBeTruthy()
    const node = screen.getByRole("button", { name: /View Leader Person & Spouse Person/ })
    const dots = node.querySelectorAll('circle[cx]')
    expect(dots).toHaveLength(2)
    for (const dot of dots) expect(dot.getAttribute("fill")).toBe("var(--network-fg)")
    fireEvent.keyDown(node, { key: "Enter" })
    const panel = screen.getByRole("complementary", { name: "Person details" })
    expect(within(panel).getByText(/Couples · Active · Leader Person & Spouse Person/)).toBeTruthy()
    expect(within(panel).queryByText("Belongs to")).toBeNull()
    expect(within(panel).getByRole("link", { name: "Open Spouse Person’s profile" }).getAttribute("href")).toBe("/members/spouse")
  })

  it("finds member names and group names and selects the real person", () => {
    render(<NetworkCanvas groups={groups} />)
    fireEvent.change(screen.getByRole("textbox", { name: "Find a person or DGroup" }), { target: { value: "Child" } })
    fireEvent.click(within(screen.getByLabelText("Search results")).getByRole("button", { name: /Member Person/ }))
    expect(screen.getByRole("complementary", { name: "Person details" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Child" })).toBeTruthy()
  })

  it("moves a node and its connecting paths without rebuilding the graph", async () => {
    const { container } = render(<StrictMode><NetworkCanvas groups={groups} /></StrictMode>)
    const node = screen.getByRole("button", { name: /View Member Person/ })
    const initial = node.getAttribute("transform")
    const paths = [...container.querySelectorAll("path[d]")].map((path) => path.getAttribute("d"))
    fireEvent.keyDown(node, { key: "ArrowRight" })
    await waitFor(() => expect(node.getAttribute("transform")).not.toBe(initial))
    expect([...container.querySelectorAll("path[d]")].map((path) => path.getAttribute("d"))).not.toEqual(paths)
    fireEvent.click(screen.getByRole("button", { name: "Reset node positions" }))
    await waitFor(() => expect(node.getAttribute("transform")).toBe(initial))
    await act(async () => {})
  })
})
