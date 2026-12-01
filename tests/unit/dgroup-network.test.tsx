// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { StrictMode } from "react"
import NetworkCanvas from "@/app/(dashboard)/small-groups/dgroup-network-canvas"
import { buildNetworkGraph, layoutNetwork, type NetworkGroup } from "@/lib/small-groups/network"

const person = (id: string, firstName: string, spouseId: string | null = null) => ({ id, firstName, lastName: "Person", spouseId, groupStatus: "Member" })
const groups: NetworkGroup[] = [
  { id: "parent", name: "Parent", parentGroupId: null, parentSatellite: null, groupType: "Couples", status: "Active", leader: person("leader", "Leader"), members: [person("leader", "Leader", "spouse"), person("spouse", "Spouse", "leader"), person("member", "Member")] },
  { id: "child", name: "Child", parentGroupId: "parent", parentSatellite: null, groupType: "Regular", status: "Active", leader: person("member", "Member"), members: [person("new", "New")] },
  { id: "missing", name: "Missing leader group", parentGroupId: "parent", parentSatellite: null, groupType: "Regular", status: "Active", leader: person("absent", "Absent"), members: [] },
]

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0))
  vi.stubGlobal("cancelAnimationFrame", clearTimeout)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("person network graph", () => {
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

describe("network explorer", () => {
  it("selects circular person nodes and exposes real groups and profiles", () => {
    render(<NetworkCanvas groups={groups} />)
    expect(screen.getByRole("button", { name: /View Leader Person & Spouse Person/ }).tagName.toLowerCase()).toBe("g")
    fireEvent.keyDown(screen.getByRole("button", { name: /View Leader Person & Spouse Person/ }), { key: "Enter" })
    const panel = screen.getByRole("complementary", { name: "Person details" })
    expect(within(panel).getAllByRole("link", { name: "Parent" })[0].getAttribute("href")).toBe("/small-groups/parent")
    expect(within(panel).getByRole("link", { name: "Open Spouse Person’s profile" })).toBeTruthy()
    expect(within(panel).getByText(/Membership and leadership remain individual/)).toBeTruthy()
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
