import { expect, test, type Page } from "@playwright/test";

const DEMO = "/t/alvarez-demo";

async function enter(page: Page, code = "demo-2026", pickSelf: string | null = "Danny") {
  await page.goto(DEMO);
  await page.fill("#family-code", code);
  await page.click("button[type=submit]");
  await expect(page.locator("#way-title")).toBeVisible();
  if (pickSelf) {
    await page.fill("#way-q", pickSelf);
    await page.locator(".pick-list button").first().click();
  } else {
    await page.click("text=Skip for now");
  }
  await expect(page.locator("#way-title")).toHaveCount(0);
}

test.describe.configure({ mode: "serial" });

test("a visitor without a session sees only the Gate and the API returns no person data", async ({ page, request }) => {
  await page.goto(DEMO);
  await expect(page.locator("#family-code")).toBeVisible();
  await expect(page.locator("[data-person]")).toHaveCount(0);
  const html = await page.content();
  expect(html).not.toContain("Miguel");
  const r = await request.get(`/api${DEMO}/tree`);
  expect(r.status()).toBe(401);
  expect(await r.text()).not.toContain("Miguel");
});

test("5 wrong codes from one device lock it for 15 minutes", async ({ page }) => {
  await page.goto(DEMO);
  for (let i = 0; i < 5; i++) {
    await page.fill("#family-code", `WRONG${i}`);
    await page.click("button[type=submit]");
    await expect(page.locator("#gate-err")).toBeVisible();
  }
  await expect(page.locator("#gate-err")).toContainText("Try again in 15 minutes");
  await expect(page.locator("button[type=submit]")).toBeDisabled();
});

test("cards: deceased, unknown sex, names, ages and the pop-up", async ({ page }) => {
  await enter(page);
  const miguel = page.locator('[data-person]', { hasText: 'Miguel "Mike" A.' });
  await expect(miguel).toContainText("Deceased");
  await expect(miguel).toContainText("1938–2015");
  await expect(miguel).toHaveClass(/deceased/);
  await expect(page.locator('[data-person][aria-label*="sex unknown"]', { hasText: "Alex R." })).toHaveCount(1);
  await expect(page.locator(".pcard .sex", { hasText: "?" }).first()).toBeVisible();
  // Colliding names: adult gets the middle initial, the minor never does.
  await page.click(".tab >> text=Generation");
  await expect(page.locator("[data-person]", { hasText: "Maria L. A." })).toHaveCount(1);
  await expect(page.locator("[data-person]", { hasText: /^MA♀Maria A\./ })).toHaveCount(1);

  // Keyboard: Enter opens the pop-up fast; Esc closes and returns focus.
  const card = page.locator("[data-person]", { hasText: 'Miguel "Mike" A.' });
  await card.focus();
  const t0 = Date.now();
  await page.keyboard.press("Enter");
  await expect(page.locator("#sheet-title")).toHaveText('Miguel R. Alvarez "Mike"');
  expect(Date.now() - t0).toBeLessThan(1000);
  await expect(page.locator(".sheet")).toContainText("Died at about 77");
  await expect(page.locator(".sheet")).toContainText("Grandfather");
  await page.keyboard.press("Escape");
  await expect(page.locator(".sheet")).toHaveCount(0);
  await expect(card).toBeFocused();

  // Born 1962, living → About 64. Missing location hides the row.
  await page.locator("[data-person]", { hasText: "Antonio A." }).click();
  await expect(page.locator(".sheet")).toContainText("About 64");
  await page.keyboard.press("Escape");
  await page.locator("[data-person]", { hasText: "Sofia A." }).click();
  await expect(page.locator(".sheet")).not.toContainText("Last known location");
});

test("a code viewer sees only name, sex and the under-18 note for minors", async ({ page }) => {
  await enter(page, "DEMO2026", null);
  await page.click(".tab >> text=Generation");
  await page.locator("[data-person]", { hasText: "Noah O." }).click();
  await expect(page.locator(".sheet")).toContainText("Under 18");
  await expect(page.locator(".sheet")).not.toContainText("2009");
  await expect(page.locator(".sheet")).not.toContainText("Year born");
});

test("Send a Correction: name required, then sent for review with the tree unchanged", async ({ page }) => {
  await enter(page);
  await page.locator("[data-person]", { hasText: "Antonio A." }).click();
  await page.click("text=Send a correction");
  await page.fill("#cf-proposed", "1961");
  await page.click("text=Send for review");
  await expect(page.locator("#cf-err")).toHaveText("Add your name so the owner knows who sent this");
  await page.fill("#cf-name", "Tía Carmen");
  await page.click("text=Send for review");
  await expect(page.locator(".sheet")).toContainText("Sent for review");
  await page.click("text=Done");
  await expect(page.locator(".sheet")).toContainText("1962");
});

test("Owner approves a correction, the person updates, and it can be undone", async ({ page }) => {
  await page.goto("/signin");
  await page.click("text=Daniel Alvarez");
  await page.waitForURL(`**${DEMO}`);
  await page.goto(`${DEMO}/manage`);
  const item = page.locator(".review-item", { hasText: "Antonio Alvarez" });
  await expect(item).toContainText("1962");
  await expect(item).toContainText("Tía Carmen");
  await item.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.locator(".review-item")).toHaveCount(0);
  await page.click("role=tab >> text=Activity");
  const row = page.locator(".list-plain li", { hasText: "Approved a correction" }).first();
  await expect(row).toContainText("Tía Carmen");
  await page.goto(DEMO);
  await page.click(".tab >> text=Generation");
  await expect(page.locator("[data-person]", { hasText: "Antonio A." })).toContainText("b. 1961");
  await page.goto(`${DEMO}/manage`);
  await page.click("role=tab >> text=Activity");
  await page.locator(".list-plain li", { hasText: "Approved a correction" }).first().locator("text=Undo").click();
  await page.goto(DEMO);
  await page.click(".tab >> text=Generation");
  await expect(page.locator("[data-person]", { hasText: "Antonio A." })).toContainText("b. 1962");
});

test("rotating the Family Code ends a guest session on its next request", async ({ browser }) => {
  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  await guest.goto("/t/rodriguez-preview");
  await guest.fill("#family-code", "ROD 2026");
  await guest.click("button[type=submit]");
  await expect(guest.locator("#way-title")).toBeVisible();

  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  await owner.goto("/signin");
  await owner.click("text=David Rodriguez");
  await owner.waitForURL("**/t/rodriguez-preview");
  await owner.goto("/t/rodriguez-preview/manage");
  await owner.click("role=tab >> text=Family code");
  await owner.getByRole("button", { name: "Make a new code" }).click();
  await owner.getByRole("button", { name: "Yes, make a new code" }).click();
  await expect(owner.locator("[role=status]")).toContainText("New code made");

  await guest.reload();
  await expect(guest.locator("#family-code")).toBeVisible();
  await expect(guest.locator("[data-person]")).toHaveCount(0);
});

test("usable at 360px wide", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await enter(page, "demo2026", null);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.locator("[data-person]").first().click();
  await expect(page.locator(".sheet")).toBeVisible();
  const box = await page.locator(".sheet").boundingBox();
  expect(box!.width).toBeLessThanOrEqual(360);
});
