import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import SettingsPage from "@/app/(dashboard)/settings/page"
import JoinPageSettingsPage from "@/app/(dashboard)/settings/join-page/page"

describe("Join a DGroup customization lives in Forms", () => {
  it("removes the duplicate editor from Settings navigation", () => {
    const html = renderToStaticMarkup(<SettingsPage />)
    expect(html).not.toContain("/settings/join-page")
    expect(html).not.toContain("Join Page")
    expect(html).toContain("/settings/matching")
  })

  it("redirects bookmarked Settings URLs to the Forms detail page", () => {
    expect(() => JoinPageSettingsPage()).toThrow(
      expect.objectContaining({
        digest: "NEXT_REDIRECT;replace;/forms/JoinSmallGroup;308;",
      })
    )
  })
})
