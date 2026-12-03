"use client"

import { useCallback, useEffect, useRef } from "react"
import { networkEdgePath, type NetworkEdge, type NetworkLayout, type NetworkSector, type Point, type PositionedNode } from "@/lib/small-groups/network"
import { pickNetworkLabels, type NetworkLabelBox } from "@/lib/small-groups/network-labels"

type View = Point & { scale: number }
type Pointer = { start: Point; origin: Point; nodeId: string | null; selectionId: string | null; moved: boolean }
const EMPTY_SECTORS: NetworkSector[] = []
const clampZoom = (scale: number) => Math.max(0.001, Math.min(4, scale))

/** Transient gestures write SVG attributes in one animation frame, outside React. */
export function useNetworkCanvas(nodes: PositionedNode[], edges: NetworkEdge[], layout: NetworkLayout, onSelect: (id: string | null) => void, sectors: NetworkSector[] = EMPTY_SECTORS) {
  const svg = useRef<SVGSVGElement>(null)
  const world = useRef<SVGGElement>(null)
  const nodeElements = useRef(new Map<string, SVGGElement>())
  const edgeElements = useRef(new Map<string, SVGPathElement>())
  const labelElements = useRef(new Map<string, {
    element: SVGTextElement; width: number; compactWidth: number; height: number; priority: number; offsetX: number; anchor: string; point?: Point
    variants: { element: SVGTSpanElement; full: string; compact: string }[]
  }>())
  const viewportSize = useRef({ width: 0, height: 0 })
  const positions = useRef(new Map<string, Point>())
  const view = useRef<View>({ x: 0, y: 0, scale: 1 })
  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<Pointer | null>(null)
  const pinch = useRef<{ distance: number; world: Point; scale: number } | null>(null)
  const frame = useRef<number | null>(null)
  const movedNodes = useRef(new Set<string>())
  const latest = useRef({ nodes, edges, layout, onSelect, sectors })
  useEffect(() => { latest.current = { nodes, edges, layout, onSelect, sectors } }, [nodes, edges, layout, onSelect, sectors])

  const paint = useCallback(() => {
    const current = view.current
    world.current?.setAttribute("transform", `translate(${current.x},${current.y}) scale(${current.scale})`)
    const moved = movedNodes.current
    for (const id of moved) {
      const point = positions.current.get(id)
      if (point) nodeElements.current.get(id)?.setAttribute("transform", `translate(${point.x},${point.y})`)
    }
    if (moved.size) for (const edge of latest.current.edges) {
      if (!moved.has(edge.source) && !moved.has(edge.target)) continue
      const a = positions.current.get(edge.source)
      const b = positions.current.get(edge.target)
      if (a && b) edgeElements.current.get(edge.id)?.setAttribute("d", networkEdgePath(a, b, latest.current.layout, edge.kind))
    }
    const boxes: NetworkLabelBox[] = []
    const viewport = viewportSize.current
    for (const [id, label] of labelElements.current) {
      const point = label.point ?? positions.current.get(id)
      if (!point) continue
      label.element.style.fontSize = `${11 / current.scale}px`
      label.element.style.strokeWidth = `${3 / current.scale}px`
      for (const line of label.element.querySelectorAll("[data-label-secondary]")) line.setAttribute("dy", String(16 / current.scale))
      const compact = viewport.width < 800
      const width = compact ? label.compactWidth : label.width
      for (const variant of label.variants) {
        const text = compact ? variant.compact : variant.full
        if (variant.element.textContent !== text) variant.element.textContent = text
      }
      const anchor = label.anchor
      let offsetX = label.offsetX * current.scale
      const screenY = label.element.dataset.labelScreenY
      const offsetY = screenY === undefined ? Number(label.element.getAttribute("y")) * current.scale : Number(screenY)
      if (screenY !== undefined) label.element.setAttribute("y", String(offsetY / current.scale))
      const screenX = point.x * current.scale + current.x
      const labelLeft = () => screenX + offsetX - (anchor === "middle" ? width / 2 : anchor === "end" ? width : 0) - 5
      // Nudge labels at the edges instead of flipping both fans into the same
      // narrow gap. Offscreen people must not acquire floating edge labels.
      if (screenX >= 0 && screenX <= viewport.width && width + 10 <= viewport.width - 16) {
        const left = labelLeft()
        offsetX += Math.max(8, Math.min(viewport.width - width - 18, left)) - left
      }
      label.element.setAttribute("text-anchor", anchor)
      label.element.setAttribute("x", String(offsetX / current.scale))
      for (const line of label.element.querySelectorAll("tspan")) line.setAttribute("x", String(offsetX / current.scale))
      const left = labelLeft()
      const top = point.y * current.scale + current.y + offsetY - 9
      const box = { id, left, top, width: width + 10, height: label.height, priority: label.priority }
      // Keep names away from the overlay controls as well as other names.
      if (viewport.width && (left < 8 || left + box.width > viewport.width - 8 || top < (viewport.width < 800 ? 300 : 170) || top + box.height > viewport.height - 64)) continue
      boxes.push(box)
    }
    const visible = pickNetworkLabels(boxes)
    for (const [id, label] of labelElements.current) {
      label.element.style.visibility = visible.has(id) ? "visible" : "hidden"
      label.element.setAttribute("data-label-visible", String(visible.has(id)))
    }
    moved.clear()
    frame.current = null
  }, [])
  const schedule = useCallback(() => { if (frame.current === null) frame.current = requestAnimationFrame(paint) }, [paint])
  const fit = useCallback(() => {
    const rect = svg.current?.getBoundingClientRect()
    if (!rect?.width || !positions.current.size) return
    viewportSize.current = { width: rect.width, height: rect.height }
    const points = [...positions.current.values()]
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity
    for (const point of points) { minX = Math.min(minX, point.x); minY = Math.min(minY, point.y); maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y) }
    for (const sector of latest.current.sectors) {
      minX = Math.min(minX, sector.center.x - sector.outerRadius); maxX = Math.max(maxX, sector.center.x + sector.outerRadius)
      minY = Math.min(minY, sector.center.y - sector.outerRadius); maxY = Math.max(maxY, sector.center.y + sector.outerRadius)
    }
    const top = rect.width < 800 ? 310 : 170
    const bottom = 70
    const scale = Math.min(1.5, clampZoom(Math.min((rect.width - 100) / Math.max(180, maxX - minX + 100), (rect.height - top - bottom) / Math.max(180, maxY - minY + 40))))
    view.current = { scale, x: rect.width / 2 - (minX + maxX) / 2 * scale, y: top + (rect.height - top - bottom) / 2 - (minY + maxY) / 2 * scale }
    schedule()
  }, [schedule])
  const focus = useCallback((id: string) => {
    const point = positions.current.get(id) ?? latest.current.sectors.find((sector) => `group:${sector.groupId}` === id && sector.label)?.label
    const rect = svg.current?.getBoundingClientRect()
    if (!point || !rect) return
    const scale = Math.max(0.8, view.current.scale)
    view.current = { scale, x: rect.width * 0.4 - point.x * scale, y: rect.height / 2 - point.y * scale }
    schedule()
  }, [schedule])
  const zoom = useCallback((factor: number, at?: Point) => {
    const rect = svg.current?.getBoundingClientRect()
    if (!rect) return
    const center = at ?? { x: rect.width / 2, y: rect.height / 2 }
    const current = view.current
    const scale = clampZoom(current.scale * factor)
    view.current = { scale, x: center.x - (center.x - current.x) / current.scale * scale, y: center.y - (center.y - current.y) / current.scale * scale }
    schedule()
  }, [schedule])
  const reset = useCallback(() => {
    positions.current = new Map(latest.current.nodes.map((node) => [node.id, { x: node.x, y: node.y }]))
    movedNodes.current = new Set(positions.current.keys())
    fit()
    schedule()
  }, [fit, schedule])
  const moveNode = useCallback((id: string, dx: number, dy: number) => {
    if (latest.current.layout === "radial") {
      view.current = { ...view.current, x: view.current.x + dx, y: view.current.y + dy }
      schedule()
      return
    }
    const point = positions.current.get(id)
    if (!point) return
    positions.current.set(id, { x: point.x + dx, y: point.y + dy })
    movedNodes.current.add(id)
    schedule()
  }, [schedule])

  useEffect(() => { reset() }, [nodes, reset])
  useEffect(() => {
    const element = svg.current
    if (!element) return
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      zoom(Math.exp(-event.deltaY * 0.002), { x: event.clientX - rect.left, y: event.clientY - rect.top })
    }
    element.addEventListener("wheel", wheel, { passive: false })
    return () => {
      observer.disconnect()
      element.removeEventListener("wheel", wheel)
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      frame.current = null
    }
  }, [fit, zoom])

  function localPoint(event: React.PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  function onPointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return
    const point = localPoint(event)
    pointers.current.set(event.pointerId, point)
    event.currentTarget.setPointerCapture(event.pointerId)
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const current = view.current
      pinch.current = { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), scale: current.scale, world: { x: (center.x - current.x) / current.scale, y: (center.y - current.y) / current.scale } }
      gesture.current = null
      return
    }
    const target = event.target as Element
    const personId = target.closest("[data-network-node]")?.getAttribute("data-network-node") ?? null
    const groupId = target.closest("[data-network-group]")?.getAttribute("data-network-group")
    const nodeId = layout === "radial" ? null : personId
    const origin = nodeId ? positions.current.get(nodeId) ?? point : view.current
    gesture.current = { start: point, origin: { x: origin.x, y: origin.y }, nodeId, selectionId: personId ?? (groupId ? `group:${groupId}` : null), moved: false }
  }
  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (!pointers.current.has(event.pointerId)) return
    const point = localPoint(event)
    pointers.current.set(event.pointerId, point)
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const scale = clampZoom(pinch.current.scale * Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.distance)
      view.current = { scale, x: (a.x + b.x) / 2 - pinch.current.world.x * scale, y: (a.y + b.y) / 2 - pinch.current.world.y * scale }
      schedule()
      return
    }
    const current = gesture.current
    if (!current) return
    const dx = point.x - current.start.x; const dy = point.y - current.start.y
    if (Math.hypot(dx, dy) > 4) current.moved = true
    if (!current.moved) return
    if (current.nodeId) {
      positions.current.set(current.nodeId, { x: current.origin.x + dx / view.current.scale, y: current.origin.y + dy / view.current.scale })
      movedNodes.current.add(current.nodeId)
    } else view.current = { ...view.current, x: current.origin.x + dx, y: current.origin.y + dy }
    schedule()
  }
  function endPointer(event: React.PointerEvent<SVGSVGElement>, cancelled = false) {
    const current = gesture.current
    if (!cancelled && current && !current.moved) latest.current.onSelect(current.selectionId)
    pointers.current.delete(event.pointerId)
    gesture.current = null
    pinch.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }
  const registerLabel = useCallback((id: string, element: SVGTextElement | null, priority = 0, height = 18, point?: Point) => {
    if (!element) { labelElements.current.delete(id); return }
    element.style.fontSize = `${11 / view.current.scale}px`
    element.style.strokeWidth = `${3 / view.current.scale}px`
    for (const line of element.querySelectorAll("[data-label-secondary]")) line.setAttribute("dy", String(16 / view.current.scale))
    // Measure once at registration, never trigger a layout read on pointermove.
    const lines = element.querySelectorAll("tspan")
    const variants = [...element.querySelectorAll<SVGTSpanElement>("[data-label-compact]")].map((line) => ({ element: line, full: line.dataset.labelFull!, compact: line.dataset.labelCompact! }))
    const measure = () => Math.max(...[...(lines.length ? lines : [element])].map((line) => typeof line.getComputedTextLength === "function"
      ? line.getComputedTextLength() * view.current.scale
      : (line.textContent?.length ?? 0) * 7))
    for (const variant of variants) variant.element.textContent = variant.full
    const width = measure()
    for (const variant of variants) variant.element.textContent = variant.compact
    const compactWidth = variants.length ? measure() : width
    for (const variant of variants) variant.element.textContent = variant.full
    labelElements.current.set(id, {
      element, width, compactWidth, height, priority, variants, point,
      offsetX: Number(element.dataset.labelX ?? element.getAttribute("x")),
      anchor: element.dataset.labelAnchor ?? element.getAttribute("text-anchor") ?? "start",
    })
    // Re-registering a live label during hover must not remove its hit area,
    // otherwise mouseleave and mouseenter continually undo one another.
    if (!element.hasAttribute("data-label-visible")) element.style.visibility = "hidden"
    schedule()
  }, [schedule])
  return { svg, world, nodeElements, edgeElements, registerLabel, fit, focus, zoom, reset, moveNode, onPointerDown, onPointerMove, onPointerUp: (event: React.PointerEvent<SVGSVGElement>) => endPointer(event), onPointerCancel: (event: React.PointerEvent<SVGSVGElement>) => endPointer(event, true) }
}
