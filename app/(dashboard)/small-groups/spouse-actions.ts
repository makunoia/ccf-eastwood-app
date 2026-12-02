"use server"

import { revalidatePath } from "next/cache"
import { auth } from "@/lib/auth"
import { canWrite } from "@/lib/permissions"
import { withSerializableRetry } from "@/lib/db/serializable-retry"
import { SPOUSE_ROLES } from "@/lib/family-links"
import { dGroupSpouseLinkSchema, type DGroupSpouseLinkInput } from "@/lib/validations/spouse-link"

class SpouseLinkError extends Error {}

export async function linkDGroupSpouses(raw: DGroupSpouseLinkInput): Promise<
  { success: true; data: { familyId: string } } | { success: false; error: string }
> {
  const session = await auth()
  if (!session?.user) return { success: false, error: "Not authenticated." }
  if (!canWrite(session, "Members") || !canWrite(session, "SmallGroups")) {
    return { success: false, error: "Permission to edit Members and DGroups is required." }
  }
  const parsed = dGroupSpouseLinkSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input" }
  const { groupId, memberId, spouseId, memberRole, familyName } = parsed.data
  const spouseRole = memberRole === "FatherHusband" ? "MotherWife" : "FatherHusband"

  try {
    const result = await withSerializableRetry(async (tx) => {
      const group = await tx.smallGroup.findUnique({ where: { id: groupId }, select: { groupType: true, leaderId: true } })
      if (!group || group.groupType !== "Couples") throw new SpouseLinkError("Save this DGroup as Couples before linking a husband/wife.")
      const members = await tx.member.findMany({ where: { id: { in: [memberId, spouseId] } }, select: { id: true, smallGroupId: true } })
      if (members.length !== 2) throw new SpouseLinkError("One of the selected members no longer exists.")
      if (group.leaderId !== memberId && !members.some((member) => member.id === memberId && member.smallGroupId === groupId)) {
        throw new SpouseLinkError("This member is no longer a leader or member of this DGroup.")
      }
      const families = await tx.family.findMany({
        where: { members: { some: { memberId: { in: [memberId, spouseId] }, role: { in: [...SPOUSE_ROLES] } } } },
        select: { id: true, members: { where: { role: { in: [...SPOUSE_ROLES] } }, select: { memberId: true, guestId: true } } },
      })
      if (families.some((family) => family.members.some((person) => person.guestId || (person.memberId !== memberId && person.memberId !== spouseId)))) {
        throw new SpouseLinkError("One of these members already has a husband/wife on record. Review their Family records first.")
      }
      if (families.length > 1) throw new SpouseLinkError("These members have separate Family records as husband/wife. Review them in Families before linking.")
      const existing = families[0]
      if (existing?.members.length === 2) return { familyId: existing.id }
      const family = existing ?? await tx.family.create({ data: { name: familyName }, select: { id: true } })
      for (const [personId, role] of [[memberId, memberRole], [spouseId, spouseRole]] as const) {
        await tx.familyMember.upsert({
          where: { familyId_memberId: { familyId: family.id, memberId: personId } },
          update: { role },
          create: { familyId: family.id, memberId: personId, role },
        })
      }
      return { familyId: family.id }
    })
    revalidatePath("/families")
    revalidatePath(`/families/${result.familyId}`)
    revalidatePath(`/members/${memberId}`)
    revalidatePath(`/members/${spouseId}`)
    revalidatePath("/small-groups")
    revalidatePath("/small-groups/[id]", "page")
    return { success: true, data: result }
  } catch (error) {
    return { success: false, error: error instanceof SpouseLinkError ? error.message : "Could not link husband/wife. Please try again." }
  }
}
