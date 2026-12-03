export type NetworkLabelBox = {
  id: string
  left: number
  top: number
  width: number
  height: number
  priority: number
}

/** Small canvases retain recognizable names; details and accessible labels stay full. */
export function compactNetworkLabel(value: string, maxCharacters = 15): string {
  const characters = Array.from(value)
  return characters.length > maxCharacters ? characters.slice(0, maxCharacters - 1).join("") + "…" : value
}

/** Screen-space collision checks, independent of SVG and the current zoom. */
export function pickNetworkLabels(labels: NetworkLabelBox[]): Set<string> {
  const visible = new Set<string>()
  const cells = new Map<string, NetworkLabelBox[]>()
  const cellSize = 64
  for (const label of [...labels].sort((a, b) => b.priority - a.priority)) {
    const x0 = Math.floor(label.left / cellSize)
    const x1 = Math.floor((label.left + label.width) / cellSize)
    const y0 = Math.floor(label.top / cellSize)
    const y1 = Math.floor((label.top + label.height) / cellSize)
    let blocked = false
    for (let y = y0; y <= y1 && !blocked; y++) for (let x = x0; x <= x1 && !blocked; x++) {
      blocked = (cells.get(`${x},${y}`) ?? []).some((other) => label.left < other.left + other.width && label.left + label.width > other.left && label.top < other.top + other.height && label.top + label.height > other.top)
    }
    if (blocked) continue
    visible.add(label.id)
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const key = `${x},${y}`
      const bucket = cells.get(key) ?? []
      bucket.push(label)
      cells.set(key, bucket)
    }
  }
  return visible
}
