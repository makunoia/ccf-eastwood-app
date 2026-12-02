// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { StrictMode } from "react"
import NetworkCanvas from "@/app/(dashboard)/small-groups/dgroup-network-canvas"
import { buildNetworkGraph, connectedNetworkGroups, withoutIsolatedNetworkNodes, layoutNetwork, type NetworkGroup } from "@/lib/small-groups/network"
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
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("person network graph", () => {
  it("identifies linked groups while excluding standalone groups even with a roster", () => {
    const standalone: NetworkGroup = { ...groups[1], id: "standalone", parentGroupId: null, leader: person("solo", "Solo"), members: [person("solo-member", "Solo member")] }
    const satellite: NetworkGroup = { ...standalone, id: "satellite", parentSatellite: "CCF Ortigas" }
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
