import { describe, expect, it } from "vitest"
import { duplicateDGroupSets, mergeCreatesHierarchyCycle, normalizeDGroupName } from "@/lib/small-groups/duplicates"
import { dGroupMergeSchema, dGroupMergeSelectionSchema } from "@/lib/validations/dgroup-duplicates"

describe("DGroup duplicate review", () => {
  it("matches names across case, whitespace and Unicode width without fuzzy-merging different names", () => {
    expect(normalizeDGroupName("  Ｇrace\t Group  ")).toBe("grace group")
    expect(duplicateDGroupSets([
      { id: "1", name: "Grace Group" }, { id: "2", name: " grace  group " },
      { id: "3", name: "Grace Group 2" }, { id: "4", name: "" }, { id: "5", name: "  " },
    ])).toEqual([{ key: "grace group", groups: [{ id: "1", name: "Grace Group" }, { id: "2", name: " grace  group " }] }])
  })

  it("requires distinct records, at least one duplicate and a reviewed fingerprint", () => {
    for (const duplicateIds of [[], ["keep"], ["other", "other"], Array.from({ length: 51 }, (_, i) => String(i))]) {
      expect(dGroupMergeSelectionSchema.safeParse({ keeperId: "keep", duplicateIds }).success).toBe(false)
    }
    expect(dGroupMergeSchema.safeParse({ keeperId: "keep", duplicateIds: ["other"] }).success).toBe(false)
    expect(dGroupMergeSchema.safeParse({ keeperId: "keep", duplicateIds: ["other"], fingerprint: "a".repeat(64) }).success).toBe(true)
  })

  it("rejects indirect cycles caused by merging an ancestor into its descendant", () => {
    const graph = [{ id: "old", parentGroupId: null }, { id: "middle", parentGroupId: "old" }, { id: "keep", parentGroupId: "middle" }]
    expect(mergeCreatesHierarchyCycle(graph, "keep", ["old"])).toBe(true)
    expect(mergeCreatesHierarchyCycle(graph, "old", ["keep"])).toBe(false)
  })

  it("allows sibling groups and reparenting children without cycles", () => {
    expect(mergeCreatesHierarchyCycle([
      { id: "keep", parentGroupId: null }, { id: "old", parentGroupId: null }, { id: "child", parentGroupId: "old" },
    ], "keep", ["old"])).toBe(false)
    expect(mergeCreatesHierarchyCycle([{ id: "keep", parentGroupId: "old" }, { id: "old", parentGroupId: null }], "keep", ["old"])).toBe(true)
  })
})
