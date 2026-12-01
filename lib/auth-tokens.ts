import { createHmac, timingSafeEqual } from "crypto"

const TOKEN_EXPIRY_MS = 5 * 60 * 1000 // 5 minutes

function getSecret(): string {
  const secret = process.env.AUTH_SECRET
  if (!secret) throw new Error("AUTH_SECRET is not set")
  return secret
}

/** Bind the second sign-in step to the credential version verified at the first. */
export function signPreAuthToken(userId: string, credentialVersion: number): string {
  const expiry = Date.now() + TOKEN_EXPIRY_MS
  const payload = `${userId}:${credentialVersion}:${expiry}`
  const sig = createHmac("sha256", getSecret()).update(payload).digest("hex")
  return `${payload}:${sig}`
}

/**
 * Verify a pre-auth token.
 * Returns the user and credential version if valid, or null if tampered/expired.
 */
export function verifyPreAuthToken(token: string): { userId: string; credentialVersion: number } | null {
  try {
    const parts = token.split(":")
    if (parts.length !== 4) return null
    const [userId, version, expiry, sig] = parts
    const payload = `${userId}:${version}:${expiry}`
    const expected = createHmac("sha256", getSecret()).update(payload).digest("hex")
    const sigBuf = Buffer.from(sig, "hex")
    const expectedBuf = Buffer.from(expected, "hex")
    if (sigBuf.length !== expectedBuf.length) return null
    if (!timingSafeEqual(sigBuf, expectedBuf)) return null
    if (Date.now() > parseInt(expiry, 10)) return null
    if (!/^\d+$/.test(version)) return null
    return { userId, credentialVersion: Number(version) }
  } catch {
    return null
  }
}
