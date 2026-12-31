import { expect, test } from "@playwright/test";

test("admin records a commercial agreement, activates it and sees the audit trail on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/staff/commercial");
  await expect(page.getByRole("link",{name:"sign in to the staff workspace"})).toBeVisible();
  const login = await page.request.post("/api/admin/login", { data: {email:"qa@example.test",password:"RedFox_QA_Only-2026!"} });
  expect(login.status()).toBe(200);
  await page.reload();
  await page.getByRole("button", { name: "Agreements", exact: true }).click();
  await page.locator("summary").filter({hasText:/^Draft a client agreement$/}).click();
  const draft = page.getByRole("form",{name:"Create agreement draft"});
  await draft.getByLabel("Client name").fill("Synthetic Commercial Client");
  await draft.getByLabel("Agreement reference").fill("QA-COMM-AGREEMENT");
  await draft.getByLabel("Default placement fee (INR)").fill("1200.20");
  await draft.getByLabel("Renewal date").fill(new Date(Date.now()+86400000*90).toISOString().slice(0,10));
  await draft.getByLabel("Agreed commercial terms").fill("Synthetic, no charge or external distribution.");
  await draft.getByRole("button",{name:"Create agreement draft"}).click();
  const card=page.locator("article").filter({has:page.getByRole("heading",{name:"Synthetic Commercial Client"})});
  await expect(card).toBeVisible();
  await card.locator("summary").filter({hasText:/^Manage agreement$/}).click();
  await card.locator('select[name="action"]').selectOption("activate");
  await card.getByRole("button",{name:"Save agreement action"}).click();
  await expect(card.getByText("QA-COMM-AGREEMENT · Active",{exact:true})).toBeVisible();
  await card.getByRole("button",{name:"Show audit history"}).click();
  await expect(card.getByText("Agreement activate",{exact:true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
