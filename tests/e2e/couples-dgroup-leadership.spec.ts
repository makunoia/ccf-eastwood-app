import { randomUUID } from "node:crypto"
import type { Locator } from "@playwright/test"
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
      await client.query(`DELETE FROM "SmallGroup" WHERE id = $1 OR "leaderId" = ANY($2)`, [groupId, [husbandId, wifeId]])
      await client.query(`DELETE FROM "Family" WHERE id = $1`, [familyId])
      await client.query(`DELETE FROM "Member" WHERE id = ANY($1)`, [[husbandId, wifeId]])
      await client.end()
    }
  },
})

for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
  test(`shows the simple graph and highlights only fellow DGroup members at ${viewport.width}px`, async ({ adminPage: page, coupleCase: data }, testInfo) => {
    await page.setViewportSize(viewport)
    const regularId = randomUUID()
    const regularName = `Weeknight DGroup ${data.groupId.slice(0, 4)}`
    const memberIds = Array.from({ length: 7 }, () => randomUUID())
    const familyIds = [randomUUID(), randomUUID()]
    const childGroupId = randomUUID()
    const childMembers = [randomUUID(), randomUUID()]
    try {
      await data.client.query(`UPDATE "SmallGroup" SET "parentSatellite" = NULL WHERE id = $1`, [data.groupId])
      await data.client.query(`INSERT INTO "SmallGroup" (id, name, "leaderId", "groupType", language, "createdAt", "updatedAt")
        VALUES ($1, $2, $3, 'Regular', '{}', NOW(), NOW())`, [regularId, regularName, data.husbandId])
      for (const [index, name] of ["Alex", "Ben", "Chris", "Nico", "Mia", "Paolo", "Bea"].entries()) {
        await data.client.query(`INSERT INTO "Member" (id, "firstName", "lastName", "dateJoined", "smallGroupId", language, "createdAt", "updatedAt")
          VALUES ($1, $2, 'Example', NOW(), $3, '{}', NOW(), NOW())`, [memberIds[index], name, index < 3 ? regularId : data.groupId])
      }
      for (const [index, familyId] of familyIds.entries()) {
        await data.client.query(`INSERT INTO "Family" (id, name, "createdAt", "updatedAt") VALUES ($1, 'Example couple', NOW(), NOW())`, [familyId])
        for (const [offset, role] of [[0, "FatherHusband"], [1, "MotherWife"]] as const) {
          await data.client.query(`INSERT INTO "FamilyMember" (id, "familyId", "memberId", role, "createdAt", "updatedAt")
            VALUES ($1, $2, $3, $4::"FamilyRole", NOW(), NOW())`, [randomUUID(), familyId, memberIds[3 + index * 2 + offset], role])
        }
      }
      await data.client.query(`INSERT INTO "SmallGroup" (id, name, "leaderId", "parentGroupId", "groupType", language, "createdAt", "updatedAt")
        VALUES ($1, 'Next layer DGroup', $2, $3, 'Regular', '{}', NOW(), NOW())`, [childGroupId, memberIds[3], data.groupId])
      for (const [index, name] of ["Jordan", "Micah"].entries()) await data.client.query(`INSERT INTO "Member" (id, "firstName", "lastName", "dateJoined", "smallGroupId", language, "createdAt", "updatedAt")
        VALUES ($1, $2, 'Example', NOW(), $3, '{}', NOW(), NOW())`, [childMembers[index], name, childGroupId])
      await page.goto("/small-groups?tab=network")
      await expect(page.getByRole("button", { name: "Radial", exact: true })).toHaveAttribute("aria-pressed", "true")
      const canvas = page.getByRole("group", { name: "Interactive DGroup network", exact: true })
      await expect(canvas.locator("[data-network-group], [data-sector-center], [data-node-kind='group'], rect")).toHaveCount(0)
      await expect(canvas.locator("path")).toHaveCount(7)
      await expect(canvas.locator("[data-network-node]")).toHaveCount(8)
      await expect(page.locator(`path[data-group-id="${regularId}"][data-edge-kind="membership"]`)).toHaveCount(3)
      await expect(page.locator(`path[data-group-id="${data.groupId}"][data-edge-kind="membership"]`)).toHaveCount(2)
      const husband = page.getByRole("button", { name: new RegExp(`^View .*${data.husbandName}.*DGroup leader$`) })
      await expect(husband).toHaveAttribute("data-node-kind", "couple")
      await expect(husband).toHaveAttribute("aria-label", new RegExp(data.wifeName))
      const nico = page.getByRole("button", { name: /^View (Nico Example & Mia Example|Mia Example & Nico Example), DGroup leader$/ })
      const hoverNode = async (node: Locator) => {
        const box = await node.locator('circle[fill="transparent"]').boundingBox()
        if (!box) throw new Error("Person node was not rendered")
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      }
      await hoverNode(page.getByRole("button", { name: "View Alex Example", exact: true }))
      await expect(page.locator('path[data-edge-highlighted="true"]')).toHaveCount(3)
      await expect(page.locator(`path[data-group-id="${regularId}"][data-edge-highlighted="true"]`)).toHaveCount(3)
      await expect(page.getByRole("button", { name: "View Ben Example", exact: true })).toHaveAttribute("data-node-highlighted", "true")
      await expect(nico).toHaveAttribute("data-node-highlighted", "false")
      await hoverNode(nico)
      await expect(page.locator(`path[data-group-id="${data.groupId}"][data-edge-highlighted="true"]`)).toHaveCount(2)
      await expect(page.locator(`path[data-group-id="${regularId}"][data-edge-highlighted="true"]`)).toHaveCount(0)
      await expect(page.locator(`path[data-group-id="${childGroupId}"][data-edge-highlighted="true"]`)).toHaveCount(0)
      await expect(page.getByRole("button", { name: "View Jordan Example", exact: true })).toHaveAttribute("data-node-highlighted", "false")
      await page.screenshot({ path: testInfo.outputPath(`simple-network-${viewport.width}.png`) })
      await hoverNode(husband)
      await expect(page.locator('path[data-edge-highlighted="true"]')).toHaveCount(0)
      await hoverNode(nico)
      // Stable leader labels must not force text layout reads on every hover.
      await page.evaluate(() => {
        Reflect.set(window, "networkLabelReads", 0)
        const original = SVGTextElement.prototype.getComputedTextLength
        SVGTextElement.prototype.getComputedTextLength = function (this: SVGTextElement) {
          Reflect.set(window, "networkLabelReads", Number(Reflect.get(window, "networkLabelReads")) + 1)
          return original.call(this)
        }
      })
      for (let count = 0; count < 3; count++) { await hoverNode(husband); await hoverNode(nico) }
      expect(await page.evaluate(() => Reflect.get(window, "networkLabelReads"))).toBe(0)
      await husband.focus()
      await husband.press("Enter")
      const panel = page.getByRole("complementary", { name: "Person details" })
      await expect(panel.getByRole("link", { name: regularName, exact: true })).toBeVisible()
      await expect(panel.getByRole("link", { name: data.groupName, exact: true })).toBeVisible()
      await expect(panel.getByText(`· Regular · Active · ${data.husbandName}`, { exact: false })).toBeVisible()
      await expect(panel.getByRole("link", { name: `Open ${data.wifeName}’s profile`, exact: true })).toBeVisible()
    } finally {
      await data.client.query(`DELETE FROM "Member" WHERE id = ANY($1)`, [childMembers])
      await data.client.query(`DELETE FROM "SmallGroup" WHERE id = $1`, [childGroupId])
      await data.client.query(`DELETE FROM "Family" WHERE id = ANY($1)`, [familyIds])
      await data.client.query(`DELETE FROM "Member" WHERE id = ANY($1)`, [memberIds])
      await data.client.query(`DELETE FROM "SmallGroup" WHERE id = $1`, [regularId])
    }
  })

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
    const leader = page.getByRole("button", { name: new RegExp(`^View .*${data.husbandName}.*DGroup leader$`) })
    await expect(leader).toHaveAttribute("data-node-kind", "couple")
    await expect(leader).toHaveAttribute("aria-label", new RegExp(data.wifeName))
    await expect(leader.locator('circle[cx][fill="var(--network-fg)"]')).toHaveCount(2)
    await expect(page.locator('[data-node-kind="group"]')).toHaveCount(0)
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
    const wife = page.getByRole("button", { name: new RegExp(`^View .*${data.wifeName}.*DGroup leader$`) })
    await expect(wife).toHaveAttribute("data-node-kind", "couple")
    await expect(page.locator("[data-network-group], [data-sector-center], [data-node-kind='group']")).toHaveCount(0)
    await wife.focus()
    await wife.press("Enter")
    const details = page.getByRole("complementary", { name: "Person details" })
    await expect(details.getByText(/Spouses lead Couples DGroups together/)).toBeVisible()
    await expect(details.getByRole("link", { name: data.groupName, exact: true })).toBeVisible()
    await expect(details.getByText(`· Couples · Active · ${data.husbandName} & ${data.wifeName}`, { exact: false })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`couples-network-${viewport.width}.png`) })
    await details.getByRole("link", { name: `Open ${data.wifeName}’s profile`, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/members/${data.wifeId}$`))
  })
}
