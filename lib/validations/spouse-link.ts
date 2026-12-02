import { z } from "zod"

export const dGroupSpouseLinkSchema = z.object({
  groupId: z.string().trim().min(1, "DGroup is required"),
  memberId: z.string().trim().min(1, "Member is required"),
  spouseId: z.string().trim().min(1, "Choose a husband or wife"),
  memberRole: z.enum(["FatherHusband", "MotherWife"], { error: "Choose this member's role" }),
  familyName: z.string().trim().min(1, "Family name is required").max(200),
}).refine((value) => value.memberId !== value.spouseId, {
  path: ["spouseId"], message: "A member cannot be their own spouse",
})

export type DGroupSpouseLinkInput = z.infer<typeof dGroupSpouseLinkSchema>

export type MemberSpouseState = {
  spouse: { memberId: string | null; guestId: string | null; firstName: string; lastName: string } | null
  canLink: boolean
}
