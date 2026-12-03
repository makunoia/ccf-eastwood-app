import { randomUUID } from "node:crypto"
import { Client } from "pg"
import { test, expect } from "./fixtures/admin-session"

for (const width of [1440, 390]) {
  test(`admin previews, cancels, then merges duplicate DGroups at ${width}px`, async ({ adminPage: page }, testInfo) => {
    const client = new Client({ connectionString: process.env.DATABASE_URL })
    await client.connect()
    const leaderId = randomUUID(), memberId = randomUUID(), keeperId = randomUUID(), duplicateId = randomUUID()
    const name = `Duplicate Review ${keeperId.slice(0, 8)}`
    try {
      for (const [id, firstName] of [[leaderId, "MergeLeader"], [memberId, "MergeMember"]]) {
        await client.query(`INSERT INTO "Member" (id, "firstName", "lastName", "dateJoined", language, "createdAt", "updatedAt") VALUES ($1, $2, 'Test', NOW(), '{}', NOW(), NOW())`, [id, firstName])
      }
      for (const id of [keeperId, duplicateId]) {
        await client.query(`INSERT INTO "SmallGroup" (id, name, "leaderId", language, "createdAt", "updatedAt") VALUES ($1, $2, $3, '{}', NOW(), NOW())`, [id, name, leaderId])
      }
      await client.query(`UPDATE "Member" SET "smallGroupId" = $1, "groupStatus" = 'Timothy' WHERE id = $2`, [duplicateId, memberId])
      await page.setViewportSize({ width, height: 900 })
      await page.goto("/small-groups")
      if (width < 640) {
        await page.getByRole("button", { name: "More actions", exact: true }).click()
        await page.getByRole("menuitem", { name: "Resolve duplicates", exact: true }).click()
      } else {
        await page.getByRole("link", { name: "Resolve duplicates", exact: true }).click()
      }
      await expect(page.getByRole("heading", { name: "Duplicate DGroups", exact: true })).toBeVisible()
      await page.getByRole("link", { name, exact: true }).click()
      await expect(page.getByRole("button", { name: "Preview merge", exact: true })).toBeDisabled()
      await page.getByRole("button", { name: `Keep ${name} (${keeperId.slice(-8)})`, exact: true }).click()
      await page.getByRole("checkbox", { name: `Merge ${name} (${duplicateId.slice(-8)})`, exact: true }).check()
      await page.getByRole("button", { name: "Preview merge", exact: true }).click()
      await expect(page.getByRole("heading", { name: "Review before merging" })).toBeVisible()
      expect((await client.query(`SELECT count(*)::int AS count FROM "SmallGroup" WHERE id = ANY($1)`, [[keeperId, duplicateId]])).rows[0].count).toBe(2)
      await page.getByRole("button", { name: "Confirm merge...", exact: true }).click()
      await page.getByRole("button", { name: "Cancel", exact: true }).click()
      await expect(page.getByRole("alertdialog")).toBeHidden()
      expect((await client.query(`SELECT "smallGroupId" FROM "Member" WHERE id = $1`, [memberId])).rows[0].smallGroupId).toBe(duplicateId)
      await page.screenshot({ path: testInfo.outputPath(`duplicates-${width}.png`), fullPage: true, animations: "disabled" })
      await page.getByRole("button", { name: "Confirm merge...", exact: true }).click()
      await page.getByRole("button", { name: "Merge DGroups", exact: true }).click()
      await expect(page).toHaveURL(/\/small-groups\/duplicates$/)
      await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0)
      expect((await client.query(`SELECT "smallGroupId", "groupStatus" FROM "Member" WHERE id = $1`, [memberId])).rows[0]).toEqual({ smallGroupId: keeperId, groupStatus: "Timothy" })
      expect((await client.query(`SELECT id FROM "SmallGroup" WHERE id = $1`, [duplicateId])).rowCount).toBe(0)
    } finally {
      await client.query(`UPDATE "Member" SET "smallGroupId" = NULL WHERE id = $1`, [memberId])
      await client.query(`DELETE FROM "SmallGroup" WHERE id = ANY($1)`, [[keeperId, duplicateId]])
      await client.query(`DELETE FROM "Member" WHERE id = ANY($1)`, [[leaderId, memberId]])
      await client.end()
    }
  })
}
