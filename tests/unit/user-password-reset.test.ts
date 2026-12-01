import { beforeEach, describe, expect, it, vi } from "vitest"
import { auth, signOut } from "@/lib/auth"
import { db } from "@/lib/db"
import { resetUserPassword } from "@/app/(dashboard)/settings/users/actions"
import { changePassword } from "@/app/(setup)/change-password/actions"
import bcrypt from "bcryptjs"

const admin = { user: { id: "admin", role: "SuperAdmin", credentialVersion: 2 } }

describe("administrator password reset", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.mocked(auth).mockResolvedValue(admin as never)
  })

  it("rejects staff and self resets", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: "staff", role: "Staff" } } as never)
    expect(await resetUserPassword("other")).toEqual({ success: false, error: "Unauthorized." })
    expect((await resetUserPassword("admin")).success).toBe(false)
  })

  it("replaces the password and invalidates sessions atomically", async () => {
    vi.spyOn(bcrypt, "hash").mockResolvedValue("hashed" as never)
    const update = vi.spyOn(db.user, "updateMany").mockResolvedValue({ count: 1 })
    const result = await resetUserPassword("staff")
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(update).toHaveBeenCalledWith({
      where: { id: "staff" },
      data: { password: "hashed", tempPassword: result.data.generatedPassword, mustChangePassword: true, credentialVersion: { increment: 1 } },
    })
  })

  it("does not let a password change overwrite a newer reset", async () => {
    vi.spyOn(bcrypt, "hash").mockResolvedValue("hashed" as never)
    const update = vi.spyOn(db.user, "updateMany").mockResolvedValue({ count: 0 })
    const form = new FormData()
    form.set("newPassword", "new-password")
    form.set("confirmPassword", "new-password")
    expect(await changePassword(null, form)).toEqual({ error: "Your account changed. Please sign in again." })
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "admin", credentialVersion: 2, mustChangePassword: true },
    }))
    expect(signOut).not.toHaveBeenCalled()
  })
})
