/** Names identify review candidates, never permission to merge automatically. */
export function normalizeDGroupName(name: string): string {
  return name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en")
}

export function duplicateDGroupSets<T extends { id: string; name: string }>(groups: T[]): { key: string; groups: T[] }[] {
  const byName = new Map<string, T[]>()
  for (const group of groups) {
    const key = normalizeDGroupName(group.name)
    if (!key) continue
    const set = byName.get(key) ?? []
    set.push(group)
    byName.set(key, set)
  }
  return [...byName].filter(([, set]) => set.length > 1)
    .map(([key, set]) => ({ key, groups: set }))
    .sort((a, b) => a.key.localeCompare(b.key))
}

/** Simulate the surviving network before changing any parent links. */
export function mergeCreatesHierarchyCycle(
  groups: { id: string; parentGroupId: string | null }[], keeperId: string, duplicateIds: string[],
): boolean {
  const removed = new Set(duplicateIds)
  const parents = new Map(groups.filter((g) => !removed.has(g.id)).map((g) => [
    g.id, g.parentGroupId && removed.has(g.parentGroupId) ? keeperId : g.parentGroupId,
  ]))
  const affected = [keeperId, ...groups.filter((g) => g.parentGroupId && removed.has(g.parentGroupId) && !removed.has(g.id)).map((g) => g.id)]
  return affected.some((id) => {
    const seen = new Set<string>()
    let next: string | null = id
    while (next) {
      if (seen.has(next)) return true
      seen.add(next)
      next = parents.get(next) ?? null
    }
    return false
  })
}
