import "server-only"
import { db } from "@/lib/db"
import { SPOUSE_ROLES } from "@/lib/family-links"
import type { MemberSpouseState } from "@/lib/validations/spouse-link"

/** A spouse outside the roster (including a guest) is still a spouse on record. */
export async function getMemberSpouseStates(memberIds: string[]) {
  const states = new Map<string, MemberSpouseState>(memberIds.map((id) => [id, { spouse: null, canLink: true }]))
  if (!memberIds.length) return states
  const families = await db.family.findMany({
    where: { members: { some: { memberId: { in: memberIds }, role: { in: [...SPOUSE_ROLES] } } } },
    select: { members: {
      where: { role: { in: [...SPOUSE_ROLES] } },
      select: {
        memberId: true, guestId: true,
        member: { select: { firstName: true, lastName: true } },
        guest: { select: { firstName: true, lastName: true } },
      },
    } },
  })
  const familyCounts = new Map<string, number>()
  for (const family of families) for (const person of family.members) {
    if (!person.memberId || !states.has(person.memberId)) continue
    const count = (familyCounts.get(person.memberId) ?? 0) + 1
    familyCounts.set(person.memberId, count)
    const partner = family.members.find((other) => other !== person)
    const name = partner?.member ?? partner?.guest
    states.set(person.memberId, {
      canLink: count === 1 && family.members.length === 1,
      spouse: count === 1 && family.members.length === 2 && partner && name
        ? { memberId: partner.memberId, guestId: partner.guestId, ...name }
        : null,
    })
  }
  return states
}
