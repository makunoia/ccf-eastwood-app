import { randomUUID } from "node:crypto"
import { Client } from "pg"
import { test as adminTest, expect } from "./fixtures/admin-session"

type CoupleCase = {
  client: Client
  groupId: string
  familyId: string
  husbandId: string
  wifeId: string
  husbandName: string
  wifeName: string
  groupName: string
}

const test = adminTest.extend<{ coupleCase: CoupleCase }>({
  coupleCase: async ({}, provide) => {
    const client = new Client({ connectionString: process.env.DATABASE_URL })
    await client.connect()
    const husbandId = randomUUID()
    const wifeId = randomUUID()
    const groupId = randomUUID()
    const familyId = randomUUID()
    const suffix = groupId.slice(0, 6)
    const husbandFirst = `Husband${suffix}`
    const wifeFirst = `Wife${suffix}`
    const groupName = `Couples ${suffix}`
    try {
      for (const [id, firstName] of [[husbandId, husbandFirst], [wifeId, wifeFirst]]) {
        await client.query(`INSERT INTO "Member" (id, "firstName", "lastName", "dateJoined", language, "createdAt", "updatedAt")
          VALUES ($1, $2, 'Cruz', NOW(), '{}', NOW(), NOW())`, [id, firstName])
      }
      await client.query(`INSERT INTO "Family" (id, name, "createdAt", "updatedAt") VALUES ($1, $2, NOW(), NOW())`, [familyId, `Family ${suffix}`])
      for (const [memberId, role] of [[husbandId, "FatherHusband"], [wifeId, "MotherWife"]]) {
        await client.query(`INSERT INTO "FamilyMember" (id, "familyId", "memberId", role, "createdAt", "updatedAt")
          VALUES ($1, $2, $3, $4::"FamilyRole", NOW(), NOW())`, [randomUUID(), familyId, memberId, role])
      }
      // Neither leader is on the roster. A satellite keeps this group in the default linked view.
      await client.query(`INSERT INTO "SmallGroup" (id, name, "leaderId", "groupType", "parentSatellite", language, "createdAt", "updatedAt")
        VALUES ($1, $2, $3, 'Couples', 'CCF Ortigas', '{}', NOW(), NOW())`, [groupId, groupName, husbandId])
      await provide({ client, groupId, familyId, husbandId, wifeId, husbandName: `${husbandFirst} Cruz`, wifeName: `${wifeFirst} Cruz`, groupName })
    } finally {
      await client.query(`UPDATE "Member" SET "smallGroupId" = NULL WHERE "smallGroupId" = $1`, [groupId])
      await client.query(`DELETE FROM "SmallGroup" WHERE id = $1`, [groupId])
      await client.query(`DELETE FROM "Family" WHERE id = $1`, [familyId])
      await client.query(`DELETE FROM "Member" WHERE id = ANY($1)`, [[husbandId, wifeId]])
      await client.end()
    }
  },
})

for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
  test(`links a husband/wife from the ${viewport.width === 1440 ? "leader" : "roster"} on the DGroup detail page at ${viewport.width}px`, async ({ adminPage: page, coupleCase: data }, testInfo) => {
    await page.setViewportSize(viewport)
    await data.client.query(`DELETE FROM "FamilyMember" WHERE "familyId" = $1 AND "memberId" = $2`, [data.familyId, data.wifeId])
    const roster = viewport.width === 390
    if (roster) await data.client.query(`UPDATE "Member" SET "smallGroupId" = $1, "groupStatus" = 'Member' WHERE id = $2`, [data.groupId, data.wifeId])
    const subject = roster ? data.wifeName : data.husbandName
    const partner = roster ? data.husbandName : data.wifeName
    await page.goto(`/small-groups/${data.groupId}`)
    if (roster) await page.getByRole("tab", { name: /Members/ }).click()
    await page.getByRole("button", { name: `Link husband/wife for ${subject}`, exact: true }).click()
    const editor = page.getByRole("region", { name: `Link husband/wife for ${subject}`, exact: true })
    await editor.getByRole("combobox", { name: "Husband/wife", exact: true }).click()
    await page.getByRole("listbox").getByRole("button", { name: partner, exact: true }).click()
    await editor.getByRole("combobox", { name: `${subject.split(" ")[0]}'s role`, exact: true }).click()
    await page.getByRole("option", { name: roster ? "Wife" : "Husband", exact: true }).click()
    await page.screenshot({ path: testInfo.outputPath(`spouse-link-${viewport.width}.png`) })
    await editor.getByRole("button", { name: "Save relationship", exact: true }).click()
    await expect(editor).toBeHidden()
    await expect(page.getByText("Husband/wife on record:", { exact: false }).first()).toBeVisible()
    expect((await data.client.query(`SELECT "familyId", role FROM "FamilyMember" WHERE "memberId" = $1`, [data.wifeId])).rows)
      .toEqual([{ familyId: data.familyId, role: "MotherWife" }])
    expect((await data.client.query(`SELECT "smallGroupId" FROM "Member" WHERE id = $1`, [data.husbandId])).rows[0].smallGroupId).toBeNull()
    await page.goto(`/members/${data.wifeId}`)
    await page.getByRole("tab", { name: "DGroups", exact: true }).click()
    const leading = page.getByRole("heading", { name: "Leading", exact: true }).locator("..")
    await expect(leading.getByRole("link", { name: data.groupName, exact: true })).toBeVisible()
    await page.goto("/small-groups?tab=network")
    const couple = page.getByRole("button", { name: new RegExp(`View .*${data.husbandName}`) })
    await expect(couple).toHaveAttribute("data-node-kind", "couple")
    await expect(couple.locator('circle[cx][fill="var(--network-fg)"]')).toHaveCount(2)
  })

  test(`shows co-leadership on both profiles and the Network map at ${viewport.width}px`, async ({ adminPage: page, coupleCase: data }, testInfo) => {
    await page.setViewportSize(viewport)
    for (const [memberId, partnerName] of [[data.husbandId, data.wifeName], [data.wifeId, data.husbandName]]) {
      await page.goto(`/members/${memberId}`)
      await page.getByRole("tab", { name: "DGroups", exact: true }).click()
      const leading = page.getByRole("heading", { name: "Leading", exact: true }).locator("..")
      await expect(leading.getByRole("link", { name: data.groupName, exact: true })).toBeVisible()
      await expect(leading.getByText(/Leading with/)).toBeVisible()
      await expect(leading.getByRole("link", { name: partnerName, exact: true })).toBeVisible()
      await expect(page.getByText("Not a member of any group", { exact: true })).toBeVisible()
    }
    await page.goto("/small-groups?tab=network")
    const couple = page.getByRole("button", { name: new RegExp(`View .*${data.husbandName}`) })
    await expect(couple).toHaveAttribute("data-node-kind", "couple")
    await expect(couple).toHaveAttribute("aria-label", new RegExp(data.wifeName))
    await expect(couple.locator('circle[cx][fill="var(--network-fg)"]')).toHaveCount(2)
    await couple.focus()
    await couple.press("Enter")
    const details = page.getByRole("complementary", { name: "Person details" })
    await expect(details.getByText(/Spouses lead Couples DGroups together/)).toBeVisible()
    await expect(details.getByRole("link", { name: data.groupName, exact: true })).toBeVisible()
    await expect(details.getByText(`· Couples · Active · ${data.husbandName} & ${data.wifeName}`, { exact: false })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`couples-network-${viewport.width}.png`) })
    await details.getByRole("link", { name: `Open ${data.wifeName}’s profile`, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/members/${data.wifeId}$`))
  })
}
