import { expect, test } from "@playwright/test";

const qaEmail = "qa@example.test";
const qaPassword = "RedFox_QA_Only-2026!";

test("employer vacancy persists and appears only in the staff queue", async ({ page, request }) => {
  await page.goto("/employers#vacancy");
  const form = page.getByRole("form", { name: "Post a vacancy" });
  await form.getByLabel("Company name").fill("Synthetic E2E Company");
  await form.getByLabel("Job role").fill("QA Service Lead");
  await form.getByLabel("Number of openings").fill("2");
  await form.getByLabel("Salary range").fill("4–6 LPA");
  await form.getByLabel(/WhatsApp number/).fill("+12025550118");
  await form.getByRole("button", { name: "Submit vacancy" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Reference:" })).toBeVisible();
  const before = await request.get("/api/admin/records?kind=vacancy");
  expect(before.status()).toBe(401);
  const login = await request.post("/api/admin/login", { data: { email: qaEmail, password: qaPassword } });
  expect(login.ok()).toBeTruthy();
  const after = await request.get("/api/admin/records?kind=vacancy");
  expect(after.ok()).toBeTruthy();
  const body = await after.json();
  expect(JSON.stringify(body)).toContain("Synthetic E2E Company");
  const publicJobs = await request.get("/api/jobs?q=QA%20Service%20Lead");
  expect((await publicJobs.json()).items).toEqual([]);
});

test("recruiter schedules an interview and reviews follow-ups after a no-login application", async ({ page }) => {
  await page.goto("/jobs/sales-executive");
  const apply = page.getByRole("form", { name: "Apply for this role" });
  await apply.getByLabel("Full name").fill("Synthetic QA Candidate");
  await apply.getByLabel(/Mobile number/).fill("+12025550119");
  await apply.getByLabel("Current city").fill("Ahmedabad");
  await apply.getByLabel("Experience").fill("Three years");
  await apply.locator('input[name="resume"]').setInputFiles({
    name: "synthetic-cv.pdf", mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\nSynthetic QA fixture only.\n%%EOF\n"),
  });
  await apply.getByRole("checkbox").check();
  await apply.getByRole("button", { name: "Send application" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Reference:" })).toBeVisible();
  await page.goto("/staff");
  await page.getByLabel("Work email").fill(qaEmail);
  await page.getByLabel("Password").fill(qaPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Signed in as")).toBeVisible();
  const after = await page.request.get("/api/admin/records?kind=application");
  expect(after.ok()).toBeTruthy();
  const queue = await after.json();
  const candidate = queue.items.find((row: {name:string}) => row.name === "Synthetic QA Candidate");
  expect(candidate).toBeTruthy();
  await page.getByRole("button", { name: "Recruitment queue", exact: true }).click();
  const card = page.locator(".staff-card").filter({ has: page.getByRole("heading", { name: "Synthetic QA Candidate" }) }).first();
  await card.getByText("Review record", { exact: true }).click();
  await card.locator("summary").filter({ hasText: /^Schedule an interview$/ }).click();
  const interview = card.getByRole("form", { name: "Schedule an interview" });
  const future = new Date(Date.now() + 86_400_000);
  const localTime = new Date(future.getTime() - future.getTimezoneOffset()*60_000).toISOString().slice(0,16);
  await interview.locator('input[name="scheduledAt"]').fill(localTime);
  await interview.getByLabel("Interview mode").selectOption("onsite");
  await interview.getByLabel("Location or meeting details").fill("Synthetic interview room");
  await interview.getByRole("button", { name: "Schedule interview" }).click();
  await expect(interview.getByRole("status")).toHaveText("Interview scheduled.");
  await page.getByRole("button", { name: "Interviews", exact: true }).click();
  await expect(page.getByText("Synthetic interview room")).toBeVisible();
  const followUp = await page.request.patch("/api/admin/records/"+candidate.id, {data:{followUpAt:future.toISOString()}});
  expect(followUp.ok()).toBeTruthy();
  await page.getByRole("button", { name: "Follow-up queue", exact: true }).click();
  await page.getByRole("button", { name: "Scheduled", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Synthetic QA Candidate" })).toBeVisible();
  await page.getByRole("button", { name: "Reports", exact: true }).click();
  await expect(page.getByRole("link", { name: /CSV/i })).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Staff sign in" })).toBeVisible();
});
