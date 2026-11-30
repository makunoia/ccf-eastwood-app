"use server"

import { revalidatePath } from "next/cache"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { canAccessEvent, canImport } from "@/lib/permissions"
import { formatPhilippinePhone, toTitleCase } from "@/lib/utils"
import type { DuplicateMatch, ImportResult, RowResolution } from "@/lib/import/types"

async function allowed(eventId: string) {
  const session = await auth()
  if (!canImport(session, "Events") || !canAccessEvent(session, eventId)) return false
  return !!await db.event.findFirst({ where: { id: eventId, type: "OneTime" }, select: { id: true } })
}

async function findPeople(email?: string, phone?: string) {
  const normalizedEmail = email?.trim()
  const normalizedPhone = phone?.trim() ? formatPhilippinePhone(phone) : null
  const contact = [
    ...(normalizedEmail ? [{ email: { equals: normalizedEmail, mode: "insensitive" as const } }] : []),
    ...(normalizedPhone ? [{ phone: normalizedPhone }] : []),
  ]
  if (!contact.length) return []
  const [members, guests] = await Promise.all([
    db.member.findMany({ where: { OR: contact }, select: { id: true, firstName: true, lastName: true, email: true, phone: true } }),
    db.guest.findMany({ where: { memberId: null, OR: contact }, select: { id: true, firstName: true, lastName: true, email: true, phone: true } }),
  ])
  return [...members.map((person) => ({ ...person, type: "member" as const })), ...guests.map((person) => ({ ...person, type: "guest" as const }))]
}

export async function checkOneTimeAttendanceDuplicates(eventId: string, rows: { email?: string; phone?: string }[]) {
  if (!await allowed(eventId)) return { success: false as const, error: "Unauthorized or event not found." }
  const matches: DuplicateMatch[] = []
  for (const [rowIndex, row] of rows.entries()) {
    const people = await findPeople(row.email, row.phone)
    if (people.length !== 1) continue
    const person = people[0]
    matches.push({ rowIndex, existingId: person.id, existingType: person.type, existingName: `${person.firstName} ${person.lastName}`, existingEmail: person.email, existingPhone: person.phone, kind: "recognized" })
  }
  return { success: true as const, data: matches }
}

export async function importOneTimeAttendance(eventId: string, rows: { mapped: Record<string, string>; resolution: RowResolution; existingId?: string; existingType?: "member" | "guest" | "small-group" | "breakout-group" }[]) {
  if (!await allowed(eventId)) return { success: false as const, error: "Unauthorized or event not found." }
  const result: ImportResult = { total: rows.length, created: 0, linked: 0, updated: 0, skipped: 0, errors: [] }
  for (const [index, row] of rows.entries()) {
    try {
      const firstName = toTitleCase((row.mapped.firstName ?? "").trim())
      const lastName = toTitleCase((row.mapped.lastName ?? "").trim())
      if (!firstName || !lastName) throw new Error("First and last name are required.")
      const people = await findPeople(row.mapped.email, row.mapped.mobileNumber)
      if (people.length > 1) throw new Error("Multiple people match this contact; resolve this row manually.")
      let person: (typeof people)[number] | undefined = people[0]
      if (row.existingId && (row.existingType === "member" || row.existingType === "guest") && row.resolution !== "create-new") {
        person = people.find((p) => p.id === row.existingId && p.type === row.existingType)
        if (!person) throw new Error("The matched person changed; review this row again.")
      } else if (person && row.resolution === "create-new") {
        throw new Error("A person already matches this contact; review this row manually.")
      }
      if (!person) {
        const guest = await db.guest.create({ data: { firstName, lastName, email: row.mapped.email?.trim() || null, phone: row.mapped.mobileNumber?.trim() ? formatPhilippinePhone(row.mapped.mobileNumber) : null, language: [] } })
        person = { ...guest, type: "guest" }
      }
      if (person.type === "member") {
        const volunteer = await db.volunteer.findFirst({ where: { eventId, memberId: person.id }, select: { id: true, attendedAt: true } })
        if (volunteer) {
          if (volunteer.attendedAt) { result.skipped++; continue }
          await db.volunteer.updateMany({ where: { id: volunteer.id, attendedAt: null }, data: { attendedAt: new Date() } })
          result.linked++; continue
        }
      }
      const personWhere = person.type === "member" ? { memberId: person.id } : { guestId: person.id }
      const existing = await db.eventRegistrant.findFirst({ where: { eventId, ...personWhere }, select: { id: true, attendedAt: true } })
      if (existing?.attendedAt) { result.skipped++; continue }
      if (existing) {
        await db.eventRegistrant.updateMany({ where: { id: existing.id, attendedAt: null }, data: { attendedAt: new Date() } })
        result.linked++
      } else {
        await db.eventRegistrant.create({ data: { eventId, ...personWhere, registrationSource: "WalkIn", attendedAt: new Date() } })
        result.created++
      }
    } catch (error) {
      result.skipped++
      result.errors.push({ row: index + 1, message: error instanceof Error ? error.message : "Unable to import row." })
    }
  }
  revalidatePath(`/event/${eventId}/checkin`)
  revalidatePath(`/event/${eventId}/registrants`)
  return { success: true as const, data: result }
}
