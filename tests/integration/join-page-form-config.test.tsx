import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { renderToStaticMarkup } from "react-dom/server"
import { db } from "@/lib/db"
import { getFormConfig } from "@/lib/forms/config"
import { saveFormConfig } from "@/app/(dashboard)/forms/actions"
import GlobalFormEditorPage from "@/app/(dashboard)/forms/[key]/page"
import JoinSmallGroupPage from "@/app/join-small-group/page"

vi.mock("@/app/join-small-group/join-form", () => ({ JoinForm: () => null }))

const migrationSql = readFileSync(
  join(process.cwd(), "prisma/migrations/20261203000000_join_page_form_config/migration.sql"),
  "utf8"
)

const legacyBrand = {
  joinPageTitle: "Find your community",
  joinPageDescription: "We will help you find a DGroup.",
  joinPageLogoUrl: "/branding/logo.png",
  joinPageBackgroundImageUrl: "/branding/background.jpg",
  joinPageAccentColor: "#146ea8",
}

async function runMigration() {
  await db.$executeRawUnsafe(migrationSql)
}

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE "FormConfig", "SiteSettings" RESTART IDENTITY CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe("Join a DGroup branding consolidation", () => {
  it("keeps a fresh installation open with standard branding", async () => {
    await runMigration()
    expect(await db.formConfig.count()).toBe(0)
    expect(await getFormConfig("JoinSmallGroup")).toMatchObject({ isOpen: true, title: null })
    expect(renderToStaticMarkup(await JoinSmallGroupPage())).toContain("Find Your DGroup")
  })

  it("makes every legacy customization visible in the Forms editor and public page", async () => {
    await db.siteSettings.create({ data: { id: "singleton", ...legacyBrand } })
    await runMigration()

    expect(await getFormConfig("JoinSmallGroup")).toMatchObject({
      isOpen: true,
      eventId: null,
      title: legacyBrand.joinPageTitle,
      description: legacyBrand.joinPageDescription,
      logoUrl: legacyBrand.joinPageLogoUrl,
      bannerUrl: legacyBrand.joinPageBackgroundImageUrl,
      primaryColor: legacyBrand.joinPageAccentColor,
    })

    const editor = renderToStaticMarkup(await GlobalFormEditorPage({
      params: Promise.resolve({ key: "JoinSmallGroup" }),
    }))
    for (const value of Object.values(legacyBrand)) {
      // next/image encodes the stored image URL into its optimizer URL.
      expect(editor).toContain(value.startsWith("/") ? encodeURIComponent(value) : value)
    }
    expect(editor).toContain('href="/join-small-group"')

    const publicPage = renderToStaticMarkup(await JoinSmallGroupPage())
    for (const [key, value] of Object.entries(legacyBrand)) {
      if (key !== "joinPageAccentColor") expect(publicPage).toContain(value)
    }
    // The accent color is used only when there is no background image.
    expect((await saveFormConfig("JoinSmallGroup", null, { bannerUrl: "" })).success).toBe(true)
    expect(renderToStaticMarkup(await JoinSmallGroupPage())).toContain(
      `background-color:${legacyBrand.joinPageAccentColor}`
    )
  })

  it("fills only unset overrides, preserves closed access, and is safe to retry", async () => {
    await db.siteSettings.create({ data: { id: "singleton", ...legacyBrand } })
    const existing = await db.formConfig.create({
      data: {
        scopeKey: "global:JoinSmallGroup",
        key: "JoinSmallGroup",
        isOpen: false,
        title: "Forms title wins",
        logoUrl: "/forms-logo.png",
        primaryColor: "#123456",
      },
    })

    await runMigration()
    const first = await db.formConfig.findUniqueOrThrow({ where: { id: existing.id } })
    await runMigration()
    expect(await db.formConfig.findUniqueOrThrow({ where: { id: existing.id } })).toEqual(first)
    expect(await db.formConfig.count()).toBe(1)
    expect(first).toMatchObject({
      isOpen: false,
      title: "Forms title wins",
      logoUrl: "/forms-logo.png",
      primaryColor: "#123456",
      description: legacyBrand.joinPageDescription,
      bannerUrl: legacyBrand.joinPageBackgroundImageUrl,
    })
    const publicPage = renderToStaticMarkup(await JoinSmallGroupPage())
    expect(publicPage).not.toContain("Forms title wins")
    expect(publicPage).toContain("unavailable")
  })

  it("treats empty legacy fields as unset instead of blank overrides", async () => {
    await db.siteSettings.create({
      data: { id: "singleton", joinPageTitle: "", joinPageDescription: "" },
    })
    await runMigration()
    expect(await getFormConfig("JoinSmallGroup")).toMatchObject({
      title: null, description: null, logoUrl: null, bannerUrl: null, primaryColor: null,
    })
  })

  it("uses Forms saves immediately, and never revives legacy branding after clearing", async () => {
    await db.siteSettings.create({ data: { id: "singleton", ...legacyBrand } })
    await runMigration()
    expect((await saveFormConfig("JoinSmallGroup", null, { title: "New heading" })).success).toBe(true)
    expect(renderToStaticMarkup(await JoinSmallGroupPage())).toContain("New heading")

    expect((await saveFormConfig("JoinSmallGroup", null, {
      title: "", description: "", logoUrl: "", bannerUrl: "", primaryColor: "",
    })).success).toBe(true)
    const publicPage = renderToStaticMarkup(await JoinSmallGroupPage())
    expect(publicPage).toContain("Find Your DGroup")
    for (const value of Object.values(legacyBrand)) expect(publicPage).not.toContain(value)
  })
})
