// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { StrictMode } from "react"
import NetworkCanvas from "@/app/(dashboard)/small-groups/dgroup-network-canvas"
import { buildNetworkGraph, connectedNetworkGroups, withoutIsolatedNetworkNodes, layoutNetwork, layoutNetworkScene, networkSectorPath, networkGroupColor, type NetworkGroup } from "@/lib/small-groups/network"
import { pickNetworkLabels, compactNetworkLabel } from "@/lib/small-groups/network-labels"
import { disconnectedDGroupNetwork } from "@/tests/fixtures/dgroup-network"
import { dGroupLeaders, isDGroupLeader } from "@/lib/small-groups/leadership"

const person = (id: string, firstName: string, spouseId: string | null = null) => ({ id, firstName, lastName: "Person", spouseId, groupStatus: "Member" })
const groups: NetworkGroup[] = [
  { id: "parent", name: "Parent", parentGroupId: null, parentSatellite: null, groupType: "Couples", status: "Active", leader: person("leader", "Leader"), coLeader: person("spouse", "Spouse"), members: [person("leader", "Leader", "spouse"), person("spouse", "Spouse", "leader"), person("member", "Member")] },
  { id: "child", name: "Child", parentGroupId: "parent", parentSatellite: null, groupType: "Regular", status: "Active", leader: person("member", "Member"), members: [person("new", "New")] },
  { id: "missing", name: "Missing leader group", parentGroupId: "parent", parentSatellite: null, groupType: "Regular", status: "Active", leader: person("absent", "Absent"), members: [] },
]
const coupleName = "View Leader Person & Spouse Person, DGroup leader"
const mixed = () => [groups[0], { ...groups[1], parentGroupId: null, leader: groups[0].leader }]

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0))
  vi.stubGlobal("cancelAnimationFrame", clearTimeout)
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe("person network graph", () => {
  it("keeps one paired leader node and direct person-to-person connections", () => {
    const graph = buildNetworkGraph(groups)
    expect(graph.nodes).toHaveLength(4)
    expect(graph.personNodes.get("leader")).toBe(graph.personNodes.get("spouse"))
    expect(graph.nodes.every((node) => !node.id.startsWith("group:"))).toBe(true)
    expect(graph.edges).toContainEqual(expect.objectContaining({ source: graph.personNodes.get("leader"), target: graph.personNodes.get("member"), groupId: "parent", kind: "membership" }))
    expect(graph.edges).toContainEqual(expect.objectContaining({ source: graph.personNodes.get("member"), target: graph.personNodes.get("new"), groupId: "child", kind: "membership" }))
    expect(graph.edges).toContainEqual(expect.objectContaining({ target: graph.personNodes.get("absent"), kind: "accountability" }))
    expect(graph.edges.every((edge) => edge.source !== edge.target)).toBe(true)
  })

  it("does not infer membership from shared leadership", () => {
    const group = { ...groups[0], members: [person("member", "Member")] }
    const graph = buildNetworkGraph([group])
    const couple = graph.nodes.find((node) => node.people.length === 2)!
    expect(couple.people.map((p) => p.id)).toEqual(["leader", "spouse"])
    expect(couple.leads).toEqual([group])
    expect(couple.belongsTo).toEqual([])
    expect(graph.edges).toHaveLength(1)
    expect(isDGroupLeader(group, "spouse")).toBe(true)
  })

  it("keeps individual Regular leadership accurate inside a paired node", () => {
    const regular = { ...groups[1], leader: person("spouse", "Spouse") }
    const graph = buildNetworkGraph([groups[0], regular])
    const couple = graph.nodes.find((node) => node.people.length === 2)!
    expect(couple.leads.map((group) => group.id)).toEqual(["parent", "child"])
    expect(dGroupLeaders(regular).map((leader) => leader.id)).toEqual(["spouse"])
    expect(isDGroupLeader(regular, "leader")).toBe(false)
  })

  it("never invents spouses in a Regular roster or pairs an absent spouse", () => {
    const input = [{ ...groups[0], groupType: "Regular" as const }, { ...groups[1], members: [person("new", "New", "not-present")] }]
    expect(buildNetworkGraph(input).nodes.every((node) => node.people.length === 1)).toBe(true)
  })

  it("pairs ordinary member spouses only when memberships match", () => {
    const couples = { ...groups[0], members: [person("a", "Alex", "b"), person("b", "Bea", "a")] }
    const paired = buildNetworkGraph([couples])
    expect(paired.personNodes.get("a")).toBe(paired.personNodes.get("b"))
    expect(paired.edges).toHaveLength(1)
    const regular = { ...groups[1], members: [person("a", "Alex")] }
    const separate = buildNetworkGraph([couples, regular])
    expect(separate.personNodes.get("a")).not.toBe(separate.personNodes.get("b"))
    expect(separate.nodes.find((node) => node.id === separate.personNodes.get("b"))?.belongsTo.map((group) => group.id)).toEqual(["parent"])
  })

  it("keeps multiple groups on one person without duplicating them", () => {
    const graph = buildNetworkGraph([...groups, { ...groups[1], id: "second", name: "Second", members: [person("other", "Other")] }])
    expect(graph.nodes.find((node) => node.people.some((p) => p.id === "member"))?.leads.map((g) => g.name)).toEqual(["Child", "Second"])
    expect(graph.nodes.filter((node) => node.people.some((p) => p.id === "member"))).toHaveLength(1)
  })

  it("identifies linked groups but excludes a genuinely standalone roster", () => {
    const standalone = { ...groups[1], id: "standalone", parentGroupId: null, leader: person("solo", "Solo"), members: [person("solo-member", "Solo member")] }
    const satellite = { ...standalone, id: "satellite", leader: person("external", "External"), parentSatellite: "CCF Ortigas" }
    expect(connectedNetworkGroups([...groups, standalone, satellite]).map((group) => group.id)).toEqual(["parent", "child", "missing", "satellite"])
    expect(connectedNetworkGroups([groups[0]])).toEqual([])
  })

  it("connects all groups sharing either spouse, including empty groups", () => {
    const shared = { ...groups[0], members: [] }
    const regular = { ...groups[1], parentGroupId: null, leader: shared.coLeader!, members: [] }
    expect(connectedNetworkGroups([shared, regular])).toEqual([shared, regular])
  })

  it("recognizes leader membership even without an explicit parent", () => {
    expect(connectedNetworkGroups([groups[0], { ...groups[1], parentGroupId: null }])).toEqual([groups[0], { ...groups[1], parentGroupId: null }])
  })

  it("retains the individual upward membership of a co-leading spouse", () => {
    const upstream = { ...groups[1], id: "upstream", parentGroupId: null, members: [person("spouse", "Spouse")] }
    const shared = { ...groups[0], members: [] }
    const graph = buildNetworkGraph([upstream, shared])
    expect(connectedNetworkGroups([upstream, shared])).toEqual([upstream, shared])
    expect(graph.edges).toContainEqual(expect.objectContaining({ source: graph.personNodes.get("member"), target: graph.personNodes.get("spouse"), kind: "membership" }))
    expect(graph.nodes.find((node) => node.people.length === 2)?.belongsTo[0].members.map((member) => member.id)).toEqual(["spouse"])
  })

  it("hides isolated dots without removing ordinary person connections", () => {
    const isolated = { ...groups[1], id: "isolated", parentGroupId: null, leader: person("alone", "Alone"), members: [] }
    const graph = withoutIsolatedNetworkNodes(buildNetworkGraph([...groups, isolated]))
    expect(graph.nodes.some((node) => node.name === "Alone Person")).toBe(false)
    expect(graph.nodes.some((node) => node.name === "New Person")).toBe(true)
  })
})

describe("sunburst layout", () => {
  it("uses one center and successive annular bands for a connected tree", () => {
    const graph = buildNetworkGraph(groups)
    const scene = layoutNetworkScene(graph, "radial")
    const captions = scene.sectors.filter((sector) => sector.label)
    expect(captions.map((sector) => sector.groupId).sort()).toEqual(["child", "missing", "parent"])
    expect(new Set(scene.sectors.map((sector) => JSON.stringify(sector.center))).size).toBe(1)
    const parent = captions.find((sector) => sector.groupId === "parent")!
    const child = captions.find((sector) => sector.groupId === "child")!
    expect(child.innerRadius).toBe(parent.outerRadius)
    expect(child.startAngle).toBeGreaterThanOrEqual(parent.startAngle)
    expect(child.endAngle).toBeLessThanOrEqual(parent.endAngle)
    const member = scene.nodes.find((node) => node.id === graph.personNodes.get("member"))!
    expect(Math.hypot(member.x - parent.center.x, member.y - parent.center.y)).toBeCloseTo(parent.outerRadius)
    const leaf = scene.nodes.find((node) => node.id === graph.personNodes.get("new"))!
    expect(Math.hypot(leaf.x - child.center.x, leaf.y - child.center.y)).toBeCloseTo(child.outerRadius)
  })

  it("gives a leader's Regular and Couples DGroups distinct non-overlapping sectors", () => {
    const scene = layoutNetworkScene(buildNetworkGraph(mixed()), "radial")
    const sectors = scene.sectors.filter((sector) => sector.label)
    expect(scene.nodes.filter((node) => node.depth === 0)).toHaveLength(1)
    expect(sectors).toHaveLength(2)
    expect(sectors[0].endAngle).toBeCloseTo(sectors[1].startAngle)
    expect(sectors[0].center).toEqual(sectors[1].center)
    expect(sectors[0].innerRadius).toBe(sectors[1].innerRadius)
    expect(sectors[0].leaderId).toBe(sectors[1].leaderId)
  })

  it("keeps empty groups visible as sectors without adding fake graph nodes", () => {
    const shared = { ...groups[0], members: [] }
    const regular = { ...groups[1], parentGroupId: null, leader: shared.leader, members: [] }
    const scene = layoutNetworkScene(buildNetworkGraph([shared, regular]), "radial")
    expect(scene.nodes).toHaveLength(1)
    expect(scene.sectors.filter((sector) => sector.label)).toHaveLength(2)
    for (const sector of scene.sectors) expect(networkSectorPath(sector)).not.toMatch(/NaN|Infinity/)
  })

  it("draws a complete 360-degree ring with four valid arc segments", () => {
    const scene = layoutNetworkScene(buildNetworkGraph([groups[0]]), "radial")
    const sector = scene.sectors.find((item) => item.label)!
    expect(sector.endAngle - sector.startAngle).toBeCloseTo(Math.PI * 2)
    expect(networkSectorPath(sector).match(/A/g)).toHaveLength(4)
    expect(networkSectorPath(sector)).toMatch(/Z$/)
    expect(networkSectorPath(sector)).not.toContain("L")
  })

  it("continues terminal areas outward without inventing another generation", () => {
    const input = [{ ...groups[0], members: [...groups[0].members, person("leaf", "Leaf")] }, groups[1]]
    const scene = layoutNetworkScene(buildNetworkGraph(input), "radial")
    const continuation = scene.sectors.find((sector) => sector.groupId === "parent" && !sector.label)!
    expect(continuation.outerRadius).toBeGreaterThan(continuation.innerRadius)
    expect(scene.nodes.filter((node) => node.people.some((p) => p.id === "leaf"))).toHaveLength(1)
  })

  it("does not render an external satellite as another DGroup sector", () => {
    const scene = layoutNetworkScene(buildNetworkGraph([{ ...groups[0], parentSatellite: "CCF Ortigas" }]), "radial")
    expect(scene.sectors.filter((sector) => sector.label)).toHaveLength(1)
  })

  it("keeps group colors stable across filtering and ordering", () => {
    const first = networkGroupColor("parent")
    expect(first).toBeGreaterThanOrEqual(0)
    expect(first).toBeLessThan(6)
    expect(networkGroupColor("parent")).toBe(first)
  })

  it("keeps the other two layouts as direct person trees without sectors", () => {
    for (const mode of ["topdown", "horizontal"] as const) {
      const scene = layoutNetworkScene(buildNetworkGraph(groups), mode)
      expect(scene.sectors).toEqual([])
      expect(scene.nodes).toHaveLength(4)
    }
  })

  it("packs the sparse 161-person, 516-group network in two dimensions", () => {
    const graph = buildNetworkGraph(disconnectedDGroupNetwork())
    expect(graph.nodes).toHaveLength(161)
    expect(layoutNetworkScene(graph, "radial").sectors.filter((sector) => sector.label)).toHaveLength(516)
    for (const mode of ["radial", "topdown", "horizontal"] as const) {
      const nodes = layoutNetwork(graph, mode)
      const width = Math.max(...nodes.map((node) => node.x)) - Math.min(...nodes.map((node) => node.x))
      const height = Math.max(...nodes.map((node) => node.y)) - Math.min(...nodes.map((node) => node.y))
      expect(width / height).toBeLessThan(3)
      expect(height / width).toBeLessThan(3)
    }
  })

  it("handles disconnected satellites and cycles once, in all layouts", () => {
    const graph = buildNetworkGraph([...groups, { ...groups[1], id: "external", parentGroupId: null, parentSatellite: "Other CCF", leader: person("outside", "Outside") }, { ...groups[1], id: "a", parentGroupId: null, leader: person("a", "A"), members: [person("b", "B")] }, { ...groups[1], id: "b", parentGroupId: null, leader: person("b", "B"), members: [person("a", "A")] }])
    for (const mode of ["radial", "topdown", "horizontal"] as const) {
      const scene = layoutNetworkScene(graph, mode)
      expect(new Set(scene.nodes.map((node) => node.id)).size).toBe(graph.nodes.length)
      expect(scene.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(true)
      expect(scene.sectors.every((sector) => !/NaN|Infinity/.test(networkSectorPath(sector)))).toBe(true)
    }
  })

  it("supports a deeply nested network without recursive traversal", () => {
    const deep: NetworkGroup[] = Array.from({ length: 2000 }, (_, index) => ({ ...groups[1], id: "g" + index, parentGroupId: index ? "g" + (index - 1) : null, leader: person("p" + index, "Leader"), members: [person("p" + (index + 1), "Member")] }))
    const scene = layoutNetworkScene(buildNetworkGraph(deep), "radial")
    expect(scene.nodes).toHaveLength(2001)
    expect(scene.sectors.filter((sector) => sector.label)).toHaveLength(2000)
    expect(scene.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(true)
  })

  it("handles an empty network", () => {
    expect(layoutNetworkScene(buildNetworkGraph([]), "radial")).toEqual({ nodes: [], sectors: [] })
  })
})

describe("network labels", () => {
  it("keeps compact labels readable without splitting Unicode characters", () => {
    expect(compactNetworkLabel("Short name")).toBe("Short name")
    expect(compactNetworkLabel("A long DGroup name that cannot fit")).toBe("A long DGroup …")
    expect(compactNetworkLabel("😀😀😀😀", 3)).toBe("😀😀…")
  })
  it("suppresses overlapping names and gives selection precedence", () => {
    const visible = pickNetworkLabels([
      { id: "ordinary", left: 0, top: 0, width: 150, height: 18, priority: 0 },
      { id: "selected", left: 60, top: 0, width: 170, height: 18, priority: 100 },
      { id: "separate", left: 0, top: 40, width: 150, height: 34, priority: 0 },
    ])
    expect([...visible]).toEqual(["selected", "separate"])
  })
  it("reveals labels as zoom provides enough space", () => {
    const labels = [0, 1, 2].map((index) => ({ id: String(index), left: index * 20, top: 0, width: 90, height: 18, priority: 0 }))
    expect(pickNetworkLabels(labels).size).toBe(1)
    expect(pickNetworkLabels(labels.map((label) => ({ ...label, left: label.left * 6 }))).size).toBe(3)
  })
})

describe("sunburst explorer", () => {
  it("defaults to radial with shaded sectors, paired couples, and no DGroup nodes", () => {
    const { container } = render(<NetworkCanvas groups={mixed()} />)
    expect(screen.getByRole("button", { name: "Radial" }).getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector('[data-node-kind="group"]')).toBeNull()
    const couple = screen.getByRole("button", { name: coupleName })
    expect(couple.getAttribute("data-node-kind")).toBe("couple")
    expect(couple.querySelectorAll("circle[cx]")).toHaveLength(2)
    expect(screen.getByRole("button", { name: "View Parent, Couples DGroup" }).querySelector("path")?.getAttribute("d")).toMatch(/A/)
    expect(container.querySelectorAll('[data-edge-kind="membership"]')).toHaveLength(2)
    expect(screen.getByText("Leads 2 DGroups")).toBeTruthy()
  })

  it("highlights only one group's own members and edges on hover and keyboard focus", () => {
    const { container } = render(<NetworkCanvas groups={mixed()} />)
    const regular = screen.getByRole("button", { name: "View Child, Regular DGroup" })
    fireEvent.mouseEnter(regular)
    expect(regular.getAttribute("data-sector-highlighted")).toBe("true")
    expect(screen.getByRole("button", { name: "View Parent, Couples DGroup" }).getAttribute("data-sector-highlighted")).toBe("false")
    expect(container.querySelector('path[data-group-id="child"]')?.getAttribute("stroke")).toBe("var(--network-sector-" + networkGroupColor("child") + ")")
    expect(container.querySelector('path[data-group-id="parent"]')?.getAttribute("stroke")).toBe("var(--network-muted)")
    fireEvent.mouseLeave(regular)
    fireEvent.focus(regular)
    expect(regular.getAttribute("data-sector-highlighted")).toBe("true")
    fireEvent.blur(regular)
    expect(regular.getAttribute("data-sector-highlighted")).toBe("false")
  })

  it("selects a sector without a group vertex and opens the real DGroup", () => {
    render(<NetworkCanvas groups={mixed()} />)
    fireEvent.keyDown(screen.getByRole("button", { name: "View Child, Regular DGroup" }), { key: "Enter" })
    const panel = screen.getByRole("complementary", { name: "DGroup details" })
    expect(within(panel).getByRole("link", { name: "Open DGroup" }).getAttribute("href")).toBe("/small-groups/child")
    expect(within(panel).getByRole("button", { name: "Leader Person" })).toBeTruthy()
  })

  it("finds groups independently of person nodes", () => {
    render(<NetworkCanvas groups={groups} />)
    fireEvent.change(screen.getByRole("textbox", { name: "Find a person or DGroup" }), { target: { value: "Child" } })
    fireEvent.click(within(screen.getByLabelText("Search results")).getByRole("button", { name: /Child.*Regular DGroup/ }))
    expect(screen.getByRole("complementary", { name: "DGroup details" })).toBeTruthy()
  })

  it("keeps person search and both spouse profile links", () => {
    render(<NetworkCanvas groups={groups} />)
    fireEvent.keyDown(screen.getByRole("button", { name: coupleName }), { key: "Enter" })
    const panel = screen.getByRole("complementary", { name: "Person details" })
    expect(within(panel).getByRole("link", { name: "Open Leader Person’s profile" })).toBeTruthy()
    expect(within(panel).getByRole("link", { name: "Open Spouse Person’s profile" })).toBeTruthy()
    expect(within(panel).getByText(/Spouses lead Couples DGroups together/)).toBeTruthy()
    fireEvent.change(screen.getByRole("textbox", { name: "Find a person or DGroup" }), { target: { value: "Child" } })
    fireEvent.click(within(screen.getByLabelText("Search results")).getByRole("button", { name: /Member Person/ }))
    expect(within(screen.getByRole("complementary", { name: "Person details" })).getByRole("link", { name: "Child" })).toBeTruthy()
  })

  it("counts both co-leaders while filling the one paired mark", () => {
    render(<NetworkCanvas groups={[{ ...groups[0], parentSatellite: "CCF Ortigas", members: [] }]} />)
    expect(screen.getByText("2 leaders")).toBeTruthy()
    const couple = screen.getByRole("button", { name: coupleName })
    for (const dot of couple.querySelectorAll("circle[cx]")) expect(dot.getAttribute("fill")).toBe("var(--network-fg)")
  })

  it("retains individual leadership attribution in a couple's details", () => {
    const input = [...mixed(), { ...groups[1], id: "wife", name: "Spouse Regular", parentGroupId: null, leader: groups[0].coLeader!, members: [] }]
    render(<NetworkCanvas groups={input} />)
    fireEvent.keyDown(screen.getByRole("button", { name: coupleName }), { key: "Enter" })
    const panel = screen.getByRole("complementary", { name: "Person details" })
    expect(within(panel).getByText(/Regular · Active · Spouse Person/)).toBeTruthy()
    expect(within(panel).getByText(/Regular · Active · Leader Person/)).toBeTruthy()
  })

  it("uses community connection language", () => {
    render(<NetworkCanvas groups={groups} />)
    fireEvent.keyDown(screen.getByRole("button", { name: /View Member Person,/ }), { key: "Enter" })
    const panel = screen.getByRole("complementary", { name: "Person details" })
    expect(within(panel).getByText("Connected through")).toBeTruthy()
    expect(within(panel).queryByText("Reports to")).toBeNull()
  })

  it("keeps sectors aligned while using arrows to pan Radial view", async () => {
    const { container } = render(<StrictMode><NetworkCanvas groups={groups} /></StrictMode>)
    const node = screen.getByRole("button", { name: /View Member Person,/ })
    const position = node.getAttribute("transform")
    const world = container.querySelector("svg > g")!
    const paths = [...container.querySelectorAll("path[d]")].map((path) => path.getAttribute("d"))
    await waitFor(() => expect(world.getAttribute("transform")).toBeTruthy())
    const original = world.getAttribute("transform")
    fireEvent.keyDown(node, { key: "ArrowRight" })
    await waitFor(() => expect(world.getAttribute("transform")).not.toBe(original))
    expect(node.getAttribute("transform")).toBe(position)
    expect([...container.querySelectorAll("path[d]")].map((path) => path.getAttribute("d"))).toEqual(paths)
  })

  it("keeps node repositioning and reset in the other layouts", async () => {
    const { container } = render(<NetworkCanvas groups={groups} />)
    fireEvent.click(screen.getByRole("button", { name: "Horizontal" }))
    expect(container.querySelector("[data-network-group]")).toBeNull()
    const node = screen.getByRole("button", { name: /View Member Person,/ })
    const original = node.getAttribute("transform")
    fireEvent.keyDown(node, { key: "ArrowRight" })
    await waitFor(() => expect(node.getAttribute("transform")).not.toBe(original))
    fireEvent.click(screen.getByRole("button", { name: "Reset node positions" }))
    await waitFor(() => expect(node.getAttribute("transform")).toBe(original))
  })

  it("uses compact group types on small canvases and restores full names on larger ones", async () => {
    let width = 390
    vi.spyOn(SVGSVGElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ x: 0, y: 0, top: 0, left: 0, right: width, bottom: 660, width, height: 660, toJSON: () => ({}) }))
    const { container } = render(<NetworkCanvas groups={groups} />)
    const caption = container.querySelector('[data-label-compact="Couples"]')!
    await waitFor(() => expect(caption.textContent).toBe("Couples"))
    width = 1200
    fireEvent.click(screen.getByRole("button", { name: "Fit network to screen" }))
    await waitFor(() => expect(caption.textContent).toBe("Couples · Leader Person & Spouse Person"))
  })

  it("does not hide an existing caption's pointer target while hover re-registers its label", async () => {
    vi.spyOn(SVGSVGElement.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: 1200, bottom: 900, width: 1200, height: 900, toJSON: () => ({}) })
    const { container } = render(<NetworkCanvas groups={mixed()} />)
    const caption = container.querySelector('g[data-network-group="parent"] > text') as SVGTextElement
    await waitFor(() => expect(caption.style.visibility).toBe("visible"))
    fireEvent.mouseEnter(screen.getByRole("button", { name: "View Parent, Couples DGroup" }))
    expect(caption.style.visibility).toBe("visible")
  })

  it("hides standalone groups by default and can show connected dots only", () => {
    const isolated = { ...groups[1], id: "isolated", parentGroupId: null, leader: person("alone", "Alone"), members: [] }
    const standalone = { ...isolated, id: "standalone", leader: person("solo", "Solo"), members: [person("solo-member", "Solo member")] }
    render(<NetworkCanvas groups={[...groups, isolated, standalone]} />)
    expect(screen.queryByRole("button", { name: /View Solo Person/ })).toBeNull()
    expect(screen.getByRole("status").textContent).toBe("2 DGroups hidden")
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Network visibility" }), { key: "Enter" })
    fireEvent.click(screen.getByRole("option", { name: "Hide isolated dots only" }))
    expect(screen.getByRole("button", { name: /View Solo Person/ })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /View Alone Person/ })).toBeNull()
  })

  it("explains an empty view and offers all groups", () => {
    render(<NetworkCanvas groups={[{ ...groups[1], parentGroupId: null, members: [] }]} />)
    expect(screen.getByText("No DGroups are linked to another DGroup or satellite yet.")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Show all DGroups" }))
    expect(screen.getByRole("button", { name: /View Member Person/ })).toBeTruthy()
  })
})
