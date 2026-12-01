"use server"

import { revalidatePath } from "next/cache"
import { Prisma } from "@/app/generated/prisma/client"
import { db } from "@/lib/db"
import bcrypt from "bcryptjs"
import { generatePassword } from "@/lib/password"
import { auth } from "@/lib/auth"
import {
  createUserSchema,
  updateUserPermissionsSchema,
  type CreateUserInput,
  type UpdateUserPermissionsInput,
} from "@/lib/validations/user-management"

type ActionResult<T = void> =
  | { success: true; data: T }
  | { success: false; error: string }

async function requireSuperAdmin(): Promise<{ error: string } | null> {
  const session = await auth()
  if (!session?.user) return { error: "Not authenticated." }
  if (session.user.role !== "SuperAdmin") return { error: "Unauthorized." }
  return null
}

export async function createUser(
  raw: CreateUserInput
): Promise<ActionResult<{ id: string; generatedPassword: string }>> {
  const authError = await requireSuperAdmin()
  if (authError) return { success: false, error: authError.error }

  const parsed = createUserSchema.safeParse(raw)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input" }
  }

  const { username, name, permissions, eventIds } = parsed.data

  const hasEventsPermission = permissions.some(({ feature }) => feature === "Events")
  if (!hasEventsPermission && eventIds.length > 0) {
    return { success: false, error: "Event access requires the Events feature permission" }
  }

  if (eventIds.length > 0) {
    const eventCount = await db.event.count({ where: { id: { in: eventIds } } })
    if (eventCount !== eventIds.length) {
      return { success: false, error: "One or more selected events no longer exist" }
    }
  }

  const rawPassword = generatePassword()
  const hashedPassword = await bcrypt.hash(rawPassword, 12)

  // Flatten permission entries into one row per [feature, action] pair
  const permissionRows = permissions.flatMap(({ feature, actions }) =>
    actions.map((action) => ({ feature, action }))
  )

  try {
    const user = await db.user.create({
      data: {
        username,
        name,
        password: hashedPassword,
        tempPassword: rawPassword,
        role: "Staff",
        mustChangePassword: true,
        requiresTotpSetup: true,
        permissions: {
          create: permissionRows,
        },
        eventAccess: {
          create: eventIds.map((eventId) => ({ eventId })),
        },
      },
      select: { id: true },
    })

    revalidatePath("/settings/users")
    return { success: true, data: { id: user.id, generatedPassword: rawPassword } }
  } catch (e: unknown) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const target = e.meta?.target
      const usernameConflict = Array.isArray(target)
        ? target.includes("username")
        : typeof target === "string" && target.includes("username")
      if (usernameConflict) {
        return { success: false, error: "An account with this username already exists" }
      }
    }
    return { success: false, error: "Failed to create user" }
  }
}

export async function updateUserPermissions(
  id: string,
  raw: UpdateUserPermissionsInput
): Promise<ActionResult> {
  const authError = await requireSuperAdmin()
  if (authError) return { success: false, error: authError.error }

  const parsed = updateUserPermissionsSchema.safeParse(raw)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input" }
  }

  const { username, role, permissions, eventIds } = parsed.data

  const hasEventsPermission = permissions.some(({ feature }) => feature === "Events")
  if (!hasEventsPermission && eventIds.length > 0) {
    return { success: false, error: "Event access requires the Events feature permission" }
  }

  const target = await db.user.findUnique({ where: { id }, select: { id: true } })
  if (!target) return { success: false, error: "User not found" }

  if (eventIds.length > 0) {
    const eventCount = await db.event.count({ where: { id: { in: eventIds } } })
    if (eventCount !== eventIds.length) {
      return { success: false, error: "One or more selected events no longer exist" }
    }
  }

  const permissionRows = permissions.flatMap(({ feature, actions }) =>
    actions.map((action) => ({ userId: id, feature, action }))
  )

  try {
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { username, role } })
      await tx.userPermission.deleteMany({ where: { userId: id } })
      if (permissionRows.length > 0) await tx.userPermission.createMany({ data: permissionRows })
      await tx.userEventAccess.deleteMany({ where: { userId: id } })
      if (eventIds.length > 0) {
        await tx.userEventAccess.createMany({ data: eventIds.map((eventId) => ({ userId: id, eventId })) })
      }
    })

    revalidatePath("/settings/users")
    return { success: true, data: undefined }
  } catch (e: unknown) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { success: false, error: "An account with this username already exists" }
    }
    return { success: false, error: "Failed to update user" }
  }
}

export async function deleteUser(id: string): Promise<ActionResult> {
  const authError = await requireSuperAdmin()
  if (authError) return { success: false, error: authError.error }

  // Prevent deletion of SuperAdmin accounts
  const target = await db.user.findUnique({ where: { id }, select: { role: true } })
  if (!target) return { success: false, error: "User not found" }
  if (target.role === "SuperAdmin") return { success: false, error: "Cannot delete a Super Admin account" }

  try {
    await db.user.delete({ where: { id } })
    revalidatePath("/settings/users")
    return { success: true, data: undefined }
  } catch {
    return { success: false, error: "Failed to delete user" }
  }
}

export async function resetUserPassword(id: string): Promise<ActionResult<{ generatedPassword: string }>> {
  const authError = await requireSuperAdmin()
  if (authError) return { success: false, error: authError.error }
  const session = await auth()
  if (session?.user?.id === id) return { success: false, error: "You cannot reset your own password here. Use account settings instead." }

  const rawPassword = generatePassword()
  const hashedPassword = await bcrypt.hash(rawPassword, 12)
  try {
    const result = await db.user.updateMany({
      where: { id },
      data: { password: hashedPassword, tempPassword: rawPassword, mustChangePassword: true, credentialVersion: { increment: 1 } },
    })
    if (result.count === 0) return { success: false, error: "User not found" }
    revalidatePath("/settings/users")
    return { success: true, data: { generatedPassword: rawPassword } }
  } catch {
    return { success: false, error: "Failed to reset password" }
  }
}
