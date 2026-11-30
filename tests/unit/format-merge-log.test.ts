import { describe, expect, it } from "vitest"
import { formatMergeLog } from "@/lib/people/format-merge-log"

describe("formatMergeLog", () => {
  it("formats existing merge reports while keeping precise UTC timestamps", () => {
    const result = formatMergeLog('Merged and deleted duplicate member "Lorenzo Enriquez" (abc123) by Super Admin.\nCarried over: 1 led DGroup.\nConflicting values — the keeper\'s were kept:\n• dateJoined: kept "2025-10-03T21:08:34.000Z", discarded "2026-05-24T01:43:00.499Z"')
    expect(result).toContain('duplicate member "Lorenzo Enriquez" by Super Admin.')
    expect(result).toContain('Date Joined: kept "Oct 3, 2025 at 21:08:34.000 UTC", discarded "May 24, 2026 at 01:43:00.499 UTC"')
    expect(result).toContain("Carried over: 1 led DGroup.")
  })

  it("leaves unrecognized lines and ordinary values intact", () => {
    expect(formatMergeLog('• email: kept "a@example.com", discarded "b@example.com"\nOther details')).toBe('• Email: kept "a@example.com", discarded "b@example.com"\nOther details')
  })
})
