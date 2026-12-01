import { afterEach, describe, expect, it, vi } from "vitest"
import { signPreAuthToken, verifyPreAuthToken } from "@/lib/auth-tokens"

describe("pre-authentication credential version", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers() })

  it("binds the signed token to a credential version and rejects tampering", () => {
    vi.stubEnv("AUTH_SECRET", "test-secret")
    const token = signPreAuthToken("user-1", 3)
    expect(verifyPreAuthToken(token)).toEqual({ userId: "user-1", credentialVersion: 3 })
    expect(verifyPreAuthToken(token.replace(":3:", ":4:"))).toBeNull()
  })

  it("rejects expired tokens and tokens from the former format", () => {
    vi.stubEnv("AUTH_SECRET", "test-secret")
    vi.useFakeTimers()
    const token = signPreAuthToken("user-1", 0)
    vi.advanceTimersByTime(5 * 60 * 1000 + 1)
    expect(verifyPreAuthToken(token)).toBeNull()
    expect(verifyPreAuthToken("user-1:123:signature")).toBeNull()
  })
})
