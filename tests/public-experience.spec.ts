import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const width of [320, 390, 768, 1440]) {
  test(`homepage fits ${width}px and has both entry points`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 840 });
    const response = await page.goto("/");
    expect(response?.ok()).toBeTruthy();
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: /hire|vacancy|employers/i }).first()).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: /find jobs|explore jobs|browse jobs/i }).first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    expect(overflow).toBe(false);
    if (width === 390 || width === 1440) await page.screenshot({path:info.outputPath(`home-${width}.png`),animations:"disabled"});
  });
}

for (const path of ["/", "/jobs", "/employers", "/contact"]) {
  test(`${path} has no serious or critical Axe findings`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("main")).toBeVisible();
    const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(audit.violations.filter(({ impact }) => impact === "critical" || impact === "serious")).toEqual([]);
  });
}

test("job search handles no matches and public access does not disclose staff data", async ({ page, request }) => {
  await page.goto("/jobs?q=rf-unmatched-987shvs");
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByRole("heading", { name: "No matching openings" })).toBeVisible();
  const res = await request.get("/api/admin/records");
  expect([401, 403]).toContain(res.status());
});

test("homepage loads within a local transfer budget without third-party assets", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!new URL(url).hostname.match(/^(127\.0\.0\.1|localhost)$/)) external.push(url);
  });
  await page.goto("/");
  await expect(page.getByRole("main")).toBeVisible();
  const result = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    return {
      initialTransfer: nav.transferSize + resources.reduce((n, entry) => n + entry.transferSize, 0),
      responseStart: nav.responseStart,
    };
  });
  expect(external).toEqual([]);
  expect(result.initialTransfer).toBeGreaterThan(0);
  expect(result.initialTransfer).toBeLessThan(750_000);
  expect(result.responseStart).toBeLessThan(4_000);
});

test("local demo is not advertised for public indexing", async ({ page, request }) => {
  const robots = await request.get("/robots.txt");
  expect((await robots.text())).toMatch(/Disallow:\s*\/$/m);
  await page.goto("/jobs/sales-executive");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});
