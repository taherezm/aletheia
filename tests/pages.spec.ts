import { test, expect } from "@playwright/test";
import path from "node:path";

test("published reader loads its EPUB and fonts, and imports a local book", async ({ page }, info) => {
  const failures: string[] = [];
  page.on("pageerror", error => failures.push(error.message));
  page.on("response", response => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`); });
  await page.goto("./");
  await expect(page.locator("iframe")).toHaveAttribute("data-ready", "true", { timeout: 30000 });
  const text = page.frameLocator("iframe").locator("p").first();
  await expect(text).toContainText("Every art");
  expect(await text.evaluate(el => getComputedStyle(el).fontSize)).toBe(info.project.name === "phone" ? "19px" : "21px");
  expect(await text.evaluate(el => Array.from(el.ownerDocument.fonts).some(font => font.family === "Castoro" && font.status === "loaded"))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `test-results/pages-${info.project.name}.png` });
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await page.getByRole("button", { name: "INTRODUCTION", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("h2").first()).toContainText("INTRODUCTION");
  await page.locator('input[type="file"]').setInputFiles(path.resolve("tests/fixtures/on-liberty.epub"));
  await expect(page.getByRole("heading", { name: "On Liberty", exact: true })).toBeVisible();
  await expect(page.locator("iframe")).toHaveAttribute("data-ready", "true");
  expect(failures).toEqual([]);
});
