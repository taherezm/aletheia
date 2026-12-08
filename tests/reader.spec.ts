import { test, expect, type Page } from "@playwright/test";
import path from "node:path";

const tutorNote = "A bridle is worth making because someone wants to ride a horse. Riding gives the bridle maker a reason to do the work, which is why Aristotle gives the rider’s aim priority here.";

async function activate(page: Page) {
  const button = page.getByRole("button", { name: "de-jargon", exact: true });
  if (test.info().project.name === "phone") await button.tap();
  else await button.click();
}

async function ready(page: Page) {
  await page.goto("/");
  await expect(page.frameLocator("iframe").locator("p").first()).toContainText("Every art");
  await expect(page.getByText("Opening the book…")).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveAttribute("data-ready", "true");
}

async function select(page: Page, text: string, occurrence = 0, spanNext = false) {
  await expect(page.locator("iframe")).toHaveAttribute("data-ready", "true");
  const iframe = page.frames().find(f => f.url() === "about:srcdoc")!;
  const result = await iframe.evaluate(({ text, occurrence, spanNext }) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    let count = 0;
    while ((node = walker.nextNode())) {
      const index = node.textContent!.indexOf(text);
      if (index < 0 || count++ !== occurrence) continue;
      const range = document.createRange();
      range.setStart(node, index);
      if (spanNext) {
        const p = node.parentElement!.closest("p")!;
        const next = p.nextElementSibling!;
        range.setEnd(next.firstChild!, Math.min(65, next.firstChild!.textContent!.length));
      } else range.setEnd(node, index + text.length);
      const top = range.getBoundingClientRect().top;
      window.parent.scrollTo(0, top + window.frameElement!.getBoundingClientRect().top + window.parent.scrollY - 250);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
      return range.toString();
    }
    throw new Error(`Text not found: ${text}`);
  }, { text, occurrence, spanNext });
  await expect(page.getByRole("button", { name: "de-jargon", exact: true })).toBeVisible();
  return result;
}

test("first visit, typography, contents, and original footnotes", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await ready(page);
  const p = page.frameLocator("iframe").locator("p").first();
  const rect = await p.boundingBox();
  expect(rect!.y + rect!.height).toBeLessThan(page.viewportSize()!.height);
  expect(await p.evaluate(el => getComputedStyle(el).fontFamily)).toContain("Castoro");
  expect(await p.evaluate(el => getComputedStyle(el).fontSize)).toBe(info.project.name === "phone" ? "19px" : "21px");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `test-results/${info.project.name}-reader.png` });
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await page.getByRole("button", { name: "INTRODUCTION", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("h2").first()).toContainText("INTRODUCTION");
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await page.locator(".toc-parent").filter({ hasText: /^BOOK I$/ }).click();
  await page.frameLocator("iframe").locator('a[id="fnref-1.1"]').click();
  await expect(page.frameLocator("iframe").locator("p").filter({ hasText: "For this term, as here employed" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("exact two-paragraph context, saved highlights, focus and layout", async ({ page }, info) => {
  await ready(page);
  const payloads: Record<string, any>[] = [];
  await page.route("**/api/explain", async route => {
    payloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { text: tutorNote } });
  });
  const selected = await select(page, "more choice-worthy", 0, true);
  expect(payloads).toHaveLength(0);
  await expect(page.getByText("Select a passage", { exact: true })).toHaveCount(0);
  const before = await page.frameLocator("iframe").locator("p").nth(2).boundingBox();
  const scrollY = await page.evaluate(() => window.scrollY);
  await activate(page);
  await expect(page.locator("#note-text")).toHaveText(tutorNote);
  expect(payloads[0].selection).toBe(selected);
  expect(payloads[0].paragraphs).toHaveLength(2);
  expect(payloads[0].paragraphs[0]).toContain("horse-furniture");
  expect(payloads[0].before).toContain("healing art");
  expect(payloads[0].after).toContain("Since then");
  expect(payloads[0].section).toContain("Chapter I");
  expect(payloads[0].cfi).toMatch(/^epubcfi\(/);
  expect(await page.frameLocator("iframe").locator("p").nth(2).boundingBox()).toEqual(before);
  const note = await page.locator(".margin-note").boundingBox();
  if (info.project.name === "desktop") expect(note!.x).toBeGreaterThan(before!.x + before!.width);
  else expect(Math.round(note!.y + note!.height)).toBe(page.viewportSize()!.height);
  await page.screenshot({ path: `test-results/${info.project.name}-note.png` });
  await page.getByRole("button", { name: "Close note" }).press("Escape");
  await expect(page.locator(".margin-note")).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  expect(await page.frameLocator("iframe").locator("body").evaluate(el => el.ownerDocument.activeElement?.tagName)).toBe("P");
  await page.reload();
  await expect(page.frameLocator("iframe").locator(".note-marker")).toHaveCount(1);
  const marker = page.frameLocator("iframe").locator(".note-marker");
  await marker.focus();
  await marker.press("Enter");
  await expect(page.locator("#note-text")).toHaveText(tutorNote);
  expect(payloads).toHaveLength(1);
});

test("late response stays at its CFI and failed requests retry", async ({ page }) => {
  await ready(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let count = 0;
  await page.route("**/api/explain", async route => {
    count++;
    if (count === 1) { await held; await route.fulfill({ json: { text: "First passage note." } }); }
    else if (count === 2) await route.fulfill({ status: 502, json: { error: "The note could not be reached." } });
    else await route.fulfill({ json: { text: "Second passage note." } });
  });
  await select(page, "Every art");
  await activate(page);
  await expect(page.locator("#note-text")).toContainText("Reading the passage");
  await page.getByRole("button", { name: "Close note" }).click();
  await select(page, "more choice-worthy");
  await activate(page);
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  release();
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("aletheia:notes:")).length)).toBe(1);
  await expect(page.locator("#note-text")).not.toContainText("First passage note");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.locator("#note-text")).toHaveText("Second passage note.");
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith("aletheia:notes:"))!)!));
  expect(stored).toHaveLength(2);
  expect(stored[0].selection).toBe("Every art");
  expect(stored[1].selection).toBe("more choice-worthy");
  expect(stored[0].cfi).not.toBe(stored[1].cfi);
});

test("imports On Liberty locally, preserves emphasis, and explains its selection", async ({ page }) => {
  await ready(page);
  const uploads: string[] = [];
  page.on("request", request => { if (request.method() === "POST") uploads.push(request.url()); });
  await page.locator('input[type="file"]').setInputFiles(path.resolve("tests/fixtures/on-liberty.epub"));
  await expect(page.getByRole("heading", { name: "On Liberty", exact: true })).toBeVisible();
  await expect(page.getByText("Opening the book…")).toHaveCount(0);
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await page.getByRole("button", { name: "CHAPTER I. INTRODUCTORY.", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("i, em").first()).toBeAttached();
  expect(uploads).toHaveLength(0);
  let payload: any;
  await page.route("**/api/explain", async route => { payload = route.request().postDataJSON(); await route.fulfill({ json: { text: "Mill is asking how far society may control an individual’s conduct." } }); });
  await select(page, "Civil, or Social Liberty");
  await activate(page);
  await expect(page.locator("#note-text")).toContainText("Mill is asking");
  expect(payload.book.title).toBe("On Liberty");
  expect(payload.book.author).toContain("Mill");
  expect(payload.section).toContain("CHAPTER I");
  expect(uploads).toHaveLength(1);
});

test("keyboard selection activates only with Enter", async ({ page }) => {
  await ready(page);
  let calls = 0;
  await page.route("**/api/explain", async route => { calls++; await route.fulfill({ json: { text: "Aristotle begins with the aims of human activities." } }); });
  await page.frameLocator("iframe").locator("p").first().evaluate(el => {
    const sel = el.ownerDocument.getSelection()!;
    (el as HTMLElement).tabIndex = -1;
    (el as HTMLElement).focus();
    sel.collapse(el.firstChild!, 1);
  });
  await page.keyboard.down("Shift");
  for (let i = 0; i < 9; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.up("Shift");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "de-jargon" })).toBeFocused();
  expect(calls).toBe(0);
  await page.keyboard.press("Enter");
  await expect(page.locator("#note-text")).toContainText("Aristotle begins");
  expect(calls).toBe(1);
});

test("endpoint rejects invalid and cross-origin requests", async ({ request }) => {
  expect((await request.post("/api/explain", { data: { selection: "" } })).status()).toBe(400);
  expect((await request.post("/api/explain", { headers: { Origin: "https://unrelated.example" }, data: {} })).status()).toBe(403);
});

test("repeated phrases retain their own context and saved highlights respond to a tap", async ({ page }) => {
  await ready(page);
  const payloads: any[] = [];
  await page.route("**/api/explain", async route => {
    const payload = route.request().postDataJSON();
    payloads.push(payload);
    await route.fulfill({ json: { text: `Note for passage ${payloads.length}.` } });
  });
  await select(page, "Chief Good", 0);
  await activate(page);
  await expect(page.locator("#note-text")).toHaveText("Note for passage 1.");
  await page.getByRole("button", { name: "Close note" }).click();
  await select(page, "Chief Good", 1);
  await activate(page);
  await expect(page.locator("#note-text")).toHaveText("Note for passage 2.");
  expect(payloads[0].selection).toBe(payloads[1].selection);
  expect(payloads[0].cfi).not.toBe(payloads[1].cfi);
  expect(payloads[0].paragraphs[0]).toContain("Every art");
  expect(payloads[1].paragraphs[0]).toContain("Since then");
  await page.getByRole("button", { name: "Close note" }).click();
  const point = await page.frameLocator("iframe").locator("body").evaluate(el => {
    const win = el.ownerDocument.defaultView! as any;
    const ranges = [...win.CSS.highlights.get("saved-notes")];
    const rect = ranges[1].getClientRects()[0];
    const frame = win.frameElement.getBoundingClientRect();
    return { x: frame.left + rect.left + 8, y: frame.top + rect.top + 8 };
  });
  if (test.info().project.name === "phone") await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  await expect(page.locator("#note-text")).toHaveText("Note for passage 2.");
  expect(payloads).toHaveLength(2);
});

test("mouse drag exposes de-jargon without making a request", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "Pointer drag is the desktop input check; phone uses native selection and touch activation.");
  await ready(page);
  let requests = 0;
  page.on("request", r => { if (r.url().includes("/api/explain")) requests++; });
  const points = await page.frameLocator("iframe").locator("p").first().evaluate(el => {
    const doc = el.ownerDocument;
    const text = el.firstChild!;
    const range = doc.createRange();
    const start = text.textContent!.indexOf("Every art");
    range.setStart(text, start);
    range.setEnd(text, start + 9);
    const rect = range.getBoundingClientRect();
    const frame = doc.defaultView!.frameElement!.getBoundingClientRect();
    return { x1: frame.left + rect.left, x2: frame.left + rect.right, y: frame.top + rect.top + rect.height / 2 };
  });
  // Send native pointer input directly, avoiding Chromium's drag-and-drop
  // interception path (this is a text selection, not a dragged element).
  const input = await page.context().newCDPSession(page);
  await input.send("Input.dispatchMouseEvent", { type: "mousePressed", x: points.x1 + 1, y: points.y, button: "left", clickCount: 1 });
  await input.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: points.x2, y: points.y, button: "left", buttons: 1 });
  await input.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: points.x2, y: points.y, button: "left", clickCount: 1 });
  await input.detach();
  await expect(page.getByRole("button", { name: "de-jargon", exact: true })).toBeVisible();
  expect(requests).toBe(0);
});
