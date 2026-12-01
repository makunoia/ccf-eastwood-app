"use server"

import { signIn } from "@/lib/auth"
import { AuthError } from "next-auth"
import { db } from "@/lib/db"
import { verifyPreAuthToken } from "@/lib/auth-tokens"
import { verifyTotpCode } from "@/lib/totp"
import { resolveLandingPathForUser } from "@/lib/landing.server"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

export async function verifyOtp(
  _prevState: { error?: string } | null,
  formData: FormData
): Promise<{ error?: string }> {
  const code = ((formData.get("code") as string | null) ?? "").replace(/\s/g, "")

  const jar = await cookies()
  const rawToken = jar.get("pre_auth_token")?.value
  const callbackUrl = jar.get("pre_auth_callback")?.value

  if (!rawToken) {
    return { error: "Session expired. Please sign in again." }
  }

  const preAuth = verifyPreAuthToken(rawToken)
  if (!preAuth) {
    jar.delete("pre_auth_token")
    redirect("/login")
  }

  const user = await db.user.findUnique({
    where: { id: preAuth.userId },
    select: { totpSecret: true, credentialVersion: true },
  })

  if (!user || user.credentialVersion !== preAuth.credentialVersion) {
    jar.delete("pre_auth_token")
    redirect("/login")
  }

  if (!user.totpSecret) {
    return { error: "Two-factor authentication is not configured." }
  }

  if (!verifyTotpCode(user.totpSecret, code)) {
    return { error: "Invalid code. Please try again." }
  }

  // Code is correct — clear the pre-auth cookie and create a real session
  jar.delete("pre_auth_token")
  jar.delete("pre_auth_callback")

  try {
    await signIn("credentials", {
      preAuthToken: rawToken,
      redirectTo: callbackUrl || await resolveLandingPathForUser(preAuth.userId),
    })
    return {}
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "Authentication failed. Please sign in again." }
    }
    throw error
  }
}
