import { z } from "zod"

export const dGroupMergeSelectionSchema = z.object({
  keeperId: z.string().trim().min(1),
  duplicateIds: z.array(z.string().trim().min(1)).min(1, "Choose at least one duplicate").max(50),
}).superRefine(({ keeperId, duplicateIds }, ctx) => {
  if (new Set(duplicateIds).size !== duplicateIds.length || duplicateIds.includes(keeperId)) {
    ctx.addIssue({ code: "custom", message: "Choose different records to keep and merge", path: ["duplicateIds"] })
  }
})

export const dGroupMergeSchema = dGroupMergeSelectionSchema.safeExtend({
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/, "Review the merge before confirming"),
})

export type DGroupMergeSelection = z.infer<typeof dGroupMergeSelectionSchema>
