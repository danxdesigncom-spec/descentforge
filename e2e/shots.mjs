// Quick visual pass: screenshots of the key screens (desktop + 360px phone).
import { chromium } from "playwright";
const BASE = process.env.BASE ?? "http://localhost:3100";
const OUT = process.argv[2];
const b = await chromium.launch();
const log = [];
async function shot(page, name) { await page.screenshot({ path: `${OUT}/${name}.png` }); log.push(name); }

// Desktop, code viewer on the demo tree
let ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
let p = await ctx.newPage();
const errors = [];
p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
p.on("pageerror", (e) => errors.push(String(e)));
await p.goto(BASE + "/");
await shot(p, "01-home");
await p.goto(BASE + "/t/alvarez-demo");
await shot(p, "02-gate");
await p.fill("#family-code", "demo 2026");
await p.click("button[type=submit]");
await p.waitForSelector("#way-title");
await shot(p, "03-who-are-you");
await p.fill("#way-q", "danny");
await p.click(".pick-list button >> nth=0");
await p.waitForTimeout(800);
await shot(p, "04-family-view");
await p.click('[data-person] >> text=Miguel "Mike" A.');
await p.waitForSelector("#sheet-title");
await shot(p, "05-popup");
await p.click("text=Send a correction");
await p.click("text=Send for review");
await shot(p, "06-correction-noname");
await p.keyboard.press("Escape");
await p.click('.tab >> text=Ancestors');
await p.waitForTimeout(600);
await shot(p, "07-ancestors");
await p.click('.tab >> text=Bloodline');
await p.waitForTimeout(600);
await shot(p, "08-bloodline");
await p.click('.tab >> text=Generation');
await p.waitForTimeout(400);
await shot(p, "09-generation");
await p.click("text=Legend");
await shot(p, "10-legend");
// minor popup
await p.click('text=Legend');
await p.click('[data-person] >> text=Noah O.');
await p.waitForSelector("#sheet-title");
await shot(p, "11-minor-popup");
await ctx.close();

// Phone 360px
ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
p = await ctx.newPage();
await p.goto(BASE + "/t/alvarez-demo");
await p.fill("#family-code", "DEMO-2026");
await p.click("button[type=submit]");
await p.waitForSelector("#way-title");
await p.click("text=Skip for now");
await p.waitForTimeout(800);
await shot(p, "12-phone-family");
await p.click('[data-person] >> nth=3');
await p.waitForSelector("#sheet-title");
await shot(p, "13-phone-sheet");
await ctx.close();

// Owner
ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
p = await ctx.newPage();
p.on("pageerror", (e) => errors.push(String(e)));
await p.goto(BASE + "/signin");
await shot(p, "14-signin");
await p.click("text=David Rodriguez");
await p.waitForURL("**/t/rodriguez-preview");
await p.waitForTimeout(600);
await shot(p, "15-owner-rodriguez");
await p.click('[data-person] >> text=David R.');
await p.waitForSelector("#sheet-title");
await p.click(".sheet-foot >> text=Edit");
await shot(p, "16-edit");
await p.click("button[aria-label=Close]");
await p.goto(BASE + "/t/rodriguez-preview/manage");
await p.waitForTimeout(500);
await shot(p, "17-manage-review");
await p.click("role=tab >> text=Family code");
await p.waitForTimeout(400);
await shot(p, "18-manage-code");
console.log(JSON.stringify({ shots: log, errors }, null, 1));
await b.close();
