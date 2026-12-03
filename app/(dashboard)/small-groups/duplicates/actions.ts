"use server"

import { revalidatePath } from "next/cache"
import { auth } from "@/lib/auth"
import { isSuperAdmin } from "@/lib/permissions"
import { db } from "@/lib/db"
import { withSerializableRetry } from "@/lib/db/serializable-retry"
import { duplicateDGroupSets } from "@/lib/small-groups/duplicates"
import { withDGroupCoLeaders } from "@/lib/small-groups/leadership-server"
import {
  applyDGroupMerge, DGroupMergeError, duplicateDGroupSelect, loadDGroupMergePlan, serializeDuplicateDGroup,
  type DGroupMergePreview, type DuplicateDGroupSet,
} from "@/lib/small-groups/merge-duplicates"
import { dGroupMergeSchema, dGroupMergeSelectionSchema } from "@/lib/validations/dgroup-duplicates"

type Result<T> = { success: true; data: T } | { success: false; error: string }

export async function getDuplicateDGroups(): Promise<Result<DuplicateDGroupSet[]>> {
  if (!isSuperAdmin(await auth())) return { success: false, error: "Unauthorized" }
  try {
    const groups = await db.smallGroup.findMany({ select: duplicateDGroupSelect, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })
    return { success: true, data: duplicateDGroupSets((await withDGroupCoLeaders(groups)).map(serializeDuplicateDGroup)) }
  } catch {
    return { success: false, error: "Could not load duplicate DGroups. Try again." }
  }
}

export async function previewDGroupMerge(raw: unknown): Promise<Result<DGroupMergePreview>> {
  if (!isSuperAdmin(await auth())) return { success: false, error: "Unauthorized" }
  const parsed = dGroupMergeSelectionSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid selection" }
  try {
    const plan = await withSerializableRetry((tx) => loadDGroupMergePlan(tx, parsed.data))
    return { success: true, data: plan.preview }
  } catch (error) {
    return { success: false, error: error instanceof DGroupMergeError ? error.message : "Could not preview this merge. Try again." }
  }
}

export async function mergeDGroupDuplicates(raw: unknown): Promise<Result<{ keeperId: string }>> {
  const session = await auth()
  if (!isSuperAdmin(session) || !session?.user?.id) return { success: false, error: "Unauthorized" }
  const parsed = dGroupMergeSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid merge" }
  try {
    await withSerializableRetry((tx) => applyDGroupMerge(tx, parsed.data, parsed.data.fingerprint, session.user.id), { timeout: 30_000 })
    // Group links appear on profiles, event workspaces and public forms as well.
    revalidatePath("/", "layout")
    return { success: true, data: { keeperId: parsed.data.keeperId } }
  } catch (error) {
    return { success: false, error: error instanceof DGroupMergeError ? error.message : "Could not merge these DGroups. Nothing was changed. Review and try again." }
  }
}
