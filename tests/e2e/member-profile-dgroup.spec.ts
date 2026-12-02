import { randomUUID } from "node:crypto"
import { Client } from "pg"
import { test as adminTest, expect } from "./fixtures/admin-session"

type DGroupCase = {
  client: Client
  memberId: string
  groupId: string
  groupName: string
  leaderName: string
  existingMemberName: string
}

const test = adminTest.extend<{ dGroupCase: DGroupCase }>({
  dGroupCase: async ({}, provide) => {
    const client = new Client({ connectionString: process.env.DATABASE_URL })
    await client.connect()
    const memberId = randomUUID()
    const leaderId = randomUUID()
    const existingId = randomUUID()
    const groupId = randomUUID()
    const suffix = groupId.slice(0, 8)
    const groupName = `Thursday ${suffix}`
    const leaderFirstName = `Maria${suffix}`
    const existingFirstName = `Roster${suffix}`
    try {
      for (const [id, firstName, lastName] of [
        [memberId, "Ana", "Reyes"], [leaderId, leaderFirstName, "Santos"], [existingId, existingFirstName, "Cruz"],
      ]) {
        await client.query(`INSERT INTO "Member" (id, "firstName", "lastName", "dateJoined", language, "createdAt", "updatedAt")
          VALUES ($1, $2, $3, NOW(), '{}', NOW(), NOW())`, [id, firstName, lastName])
      }
      await client.query(`INSERT INTO "SmallGroup" (id, name, "leaderId", language, "locationCity", "meetingFormat", "memberLimit", "scheduleDayOfWeek", "scheduleTimeStart", "scheduleTimeEnd", "createdAt", "updatedAt")
        VALUES ($1, $2, $3, '{English}', 'Pasig', 'InPerson', 10, 4, '19:00', '20:30', NOW(), NOW())`, [groupId, groupName, leaderId])
      await client.query(`UPDATE "Member" SET "smallGroupId" = $1, "groupStatus" = 'Member' WHERE id = $2`, [groupId, existingId])
      await provide({ client, memberId, groupId, groupName, leaderName: `${leaderFirstName} Santos`, existingMemberName: `${existingFirstName} Cruz` })
    } finally {
      await client.query(`UPDATE "Member" SET "smallGroupId" = NULL WHERE "smallGroupId" = $1`, [groupId])
      await client.query(`DELETE FROM "SmallGroup" WHERE id = $1`, [groupId])
      await client.query(`DELETE FROM "Member" WHERE id = ANY($1)`, [[memberId, leaderId, existingId]])
      await client.end()
    }
  },
})

test("reviews a DGroup found by member name, cancels, then confirms a leader search", async ({ adminPage: page, dGroupCase: data }, testInfo) => {
  await page.goto(`/members/${data.memberId}`)
  await page.getByRole("tab", { name: "DGroups", exact: true }).click()
  await page.getByRole("button", { name: "Add to a DGroup", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Member or DGroup name").fill(data.existingMemberName)
  await dialog.getByRole("button", { name: new RegExp(data.groupName) }).click()
  await expect(dialog.getByRole("heading", { name: data.groupName, exact: true })).toBeVisible()
  await expect(dialog.getByText("Thursday · 7:00 PM – 8:30 PM")).toBeVisible()
  await expect(dialog.getByText("Pasig", { exact: true })).toBeVisible()
  expect((await data.client.query(`SELECT "smallGroupId" FROM "Member" WHERE id = $1`, [data.memberId])).rows[0].smallGroupId).toBeNull()
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  expect((await data.client.query(`SELECT "smallGroupId" FROM "Member" WHERE id = $1`, [data.memberId])).rows[0].smallGroupId).toBeNull()

  await page.getByRole("button", { name: "Add to a DGroup", exact: true }).click()
  await dialog.getByLabel("Member or DGroup name").fill(data.leaderName)
  await dialog.getByRole("button", { name: new RegExp(data.groupName) }).click()
  await page.screenshot({ path: testInfo.outputPath("dgroup-confirm-desktop.png") })
  await dialog.getByRole("button", { name: "Confirm addition", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole("link", { name: data.groupName, exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Add to a DGroup", exact: true })).toHaveCount(0)
  expect((await data.client.query(`SELECT "smallGroupId", "groupStatus" FROM "Member" WHERE id = $1`, [data.memberId])).rows[0])
    .toMatchObject({ smallGroupId: data.groupId, groupStatus: "Member" })
  expect((await data.client.query(`SELECT action FROM "SmallGroupLog" WHERE "memberId" = $1 AND "smallGroupId" = $2`, [data.memberId, data.groupId])).rows)
    .toEqual([{ action: "MemberAdded" }])
  await page.reload()
  await page.getByRole("tab", { name: "DGroups", exact: true }).click()
  await expect(page.getByRole("link", { name: data.groupName, exact: true })).toBeVisible()
})

test("searches by DGroup name and confirms on mobile", async ({ adminPage: page, dGroupCase: data }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/members/${data.memberId}`)
  await page.getByRole("tab", { name: "DGroups", exact: true }).click()
  await page.getByRole("button", { name: "Add to a DGroup", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Member or DGroup name").fill(data.groupName)
  await dialog.getByRole("button", { name: new RegExp(data.groupName) }).click()
  await expect(dialog.getByRole("heading", { name: data.groupName, exact: true })).toBeVisible()
  expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath("dgroup-confirm-mobile.png") })
  await dialog.getByRole("button", { name: "Confirm addition", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole("link", { name: data.groupName, exact: true })).toBeVisible()
})
