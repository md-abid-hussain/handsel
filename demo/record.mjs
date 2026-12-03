// Records the takes for the demo video from the real app on localhost.
//
//   node record.mjs make        the sender packs gift 1 (real draft), recorded
//   node record.mjs gift2       packs gift 2 for the two-window shot, not recorded
//   node record.mjs open        a fresh browser unwraps gift 1 and takes things out, recorded
//                               (its first seconds are also the hook: one browser holds a gift's seat)
//   node record.mjs live        recipient and sender pages of gift 2, side by side, recorded together
//   node record.mjs all         every take above, in that order
//
// Gift ids are kept in out/gifts.json. Frames go to out/takes/<name>/.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP, launch, newContext, Recorder, moveTo, click, type, drag, sleep } from "./lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "out");
const TAKES = path.join(OUT, "takes");
const GIFTS = path.join(OUT, "gifts.json");
const PHOTOS = [path.join(HERE, "photos", "cocoa.jpg"), path.join(HERE, "photos", "dog.jpg")];

/** The made-up gift. Nothing here is about a real person. */
export const GIFT = {
  to: "Maya",
  from: "Sam",
  about: "My sister. Moved to a new city this spring, misses our Sunday pancakes, loves the sea and her small dog Biscuit.",
  letter: "Dear Maya,\n\nThe kitchen is too quiet on Sundays without you. I still make too many pancakes.\n\nCome home for a weekend soon. Biscuit can have the good spot on the sofa.",
  captions: ["Cocoa at the window, last December", "Biscuit, braver than both of us"],
  promises: ["Breakfast in bed, any Sunday", "A whole afternoon, phones away"],
  ticket: { what: "Two tickets to the winter lights", detail: "Friday 19 December, 7 pm, by the river", code: "LIGHTS-4821-MAYA", when: "Friday 19 December" },
  look: { paper: "Night stars", ribbon: "Marigold", table: "Charcoal felt", tune: "Tissue Paper Lullaby" },
};

const readGifts = () => (fs.existsSync(GIFTS) ? JSON.parse(fs.readFileSync(GIFTS, "utf8")) : {});
const saveGift = (key, id) => {
  const all = readGifts();
  all[key] = id;
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(GIFTS, JSON.stringify(all, null, 2));
};

const nextButton = (page) => page.getByRole("button", { name: /^(Next|Skip this|Look it over)$/ });
const swatch = (page, name) => page.locator("label").filter({ has: page.getByRole("radio", { name: new RegExp(`^${name}$`) }) });

/** Packs a gift through the make flow, as a sender would. Returns its id. */
export async function pack(page, { rec, draft }) {
  const mark = (n) => rec?.mark(n);
  const next = async () => {
    await click(page, nextButton(page), { ms: 450 });
    await sleep(700);
  };

  await page.goto(APP + "/", { waitUntil: "networkidle" });
  await sleep(rec ? 1500 : 300);
  mark("landing");
  await click(page, page.locator("button.land-make").first());
  await page.waitForURL(/\/make/);
  await sleep(900);

  mark("tag");
  await type(page, page.getByPlaceholder("their name"), GIFT.to, { cps: 9 });
  await sleep(250);
  await type(page, page.getByPlaceholder("your name"), GIFT.from, { cps: 9 });
  await sleep(900);
  mark("tag-done");
  await next();

  mark("letter");
  if (draft) {
    await type(page, page.locator("textarea[id^=about-]"), GIFT.about, { cps: 30 });
    await sleep(400);
    mark("draft-press");
    await click(page, page.getByRole("button", { name: "Draft it for me" }));
    await page.locator(".mk-letter-text").waitFor({ timeout: 20000 });
    mark("draft-writing");
    await page.locator("#letter-body").waitFor({ timeout: 90000 });
    mark("draft-done");
    await moveTo(page, 700, 470, 900);
    await sleep(1800);
  } else {
    await page.locator("#letter-body").fill(GIFT.letter);
  }
  await next();

  mark("photos");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), click(page, page.getByRole("button", { name: "Choose photos" }))]);
  await chooser.setFiles(PHOTOS);
  await page.getByLabel("Caption for photo 2").waitFor({ timeout: 20000 });
  await sleep(1200);
  mark("photos-in");
  await type(page, page.getByLabel("Caption for photo 1"), GIFT.captions[0], { cps: 26 });
  await page.getByLabel("Caption for photo 2").fill(GIFT.captions[1]);
  // Wait for both uploads before leaving the step.
  await page.waitForFunction(() => !document.querySelector('[aria-label^="Uploading"]'), null, { timeout: 30000 });
  await sleep(800);
  mark("photos-done");
  await next();

  mark("voice");
  await next();

  mark("promises");
  const p1 = page.getByRole("textbox", { name: "Promise 1", exact: true });
  const p2 = page.getByRole("textbox", { name: "Promise 2", exact: true });
  if (!(await p1.inputValue()).trim()) {
    await type(page, p1, GIFT.promises[0], { cps: 22 });
    await page.getByRole("textbox", { name: "Promise 2", exact: true }).fill(GIFT.promises[1]);
  } else {
    // The draft filled them; show the first one being made our own.
    await click(page, p1);
    await page.keyboard.press("Control+A");
    await page.keyboard.type(GIFT.promises[0], { delay: 45 });
    if (!(await p2.inputValue()).trim()) await p2.fill(GIFT.promises[1]);
  }
  await sleep(900);
  mark("promises-done");
  await next();

  mark("present");
  await click(page, page.getByRole("button", { name: "Add a ticket" }));
  await sleep(500);
  await type(page, page.getByLabel("What it is"), GIFT.ticket.what, { cps: 30 });
  await page.getByLabel("Details").fill(GIFT.ticket.detail);
  mark("code");
  await type(page, page.getByLabel("Code"), GIFT.ticket.code, { cps: 16 });
  await page.getByLabel("When").fill(GIFT.ticket.when);
  await sleep(1200);
  mark("present-done");
  await next();

  mark("wrapping");
  await sleep(600);
  for (const [i, name] of [GIFT.look.paper, GIFT.look.ribbon, GIFT.look.table].entries()) {
    await click(page, swatch(page, name), { ms: 520 });
    mark(`pick-${i}`);
    await sleep(900);
  }
  // A recorded tune, so the edit can carry the same music box the page plays.
  await swatch(page, GIFT.look.tune).scrollIntoViewIfNeeded();
  await swatch(page, GIFT.look.tune).click();
  await sleep(800);
  mark("wrapping-done");
  await next();

  mark("lookover");
  await sleep(1200);
  mark("wrap-press");
  await click(page, page.getByRole("button", { name: "Wrap and get the link" }));
  await page.waitForURL(/\/w\//, { timeout: 60000 });
  mark("sender-page");
  await sleep(3500);
  const id = page.url().split("/w/")[1].split(/[?#]/)[0];
  return id;
}

async function takeMake() {
  const b = await launch();
  const page = await (await newContext(b)).newPage();
  const rec = new Recorder(page, path.join(TAKES, "make"));
  await rec.start();
  const id = await pack(page, { rec, draft: true });
  await rec.stop();
  saveGift("gift1", id);
  console.log("gift1", id);
  await b.close();
}

async function takeGift2() {
  const b = await launch();
  const page = await (await newContext(b)).newPage();
  const id = await pack(page, { draft: false });
  saveGift("gift2", id);
  console.log("gift2", id);
  await b.close();
}

/**
 * Where the wrapped parcel sits. The page lays it out the same way every
 * time for a given window size; these were measured from screenshots
 * (out/tmp/geo-*.png) and are fractions of the window.
 */
export function parcelBox(page) {
  const { width: w, height: h } = page.viewportSize();
  const f = w >= 1200 ? { cx: 0.493, cy: 0.45, s: 0.235 } : { cx: 0.5, cy: 0.40, s: 0.42 };
  const size = w * f.s;
  return { x: w * f.cx - size / 2, y: h * f.cy - size / 2, width: size, height: size };
}

/** Pull the ribbon: press on the bow and draw it up and away. */
export async function pullRibbon(page, box, rec) {
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.22;
  rec?.mark("ribbon-press");
  await drag(page, [
    { x: cx, y: cy },
    { x: cx + 30, y: cy - 50, ms: 240 },
    { x: cx + 110, y: cy - 150, ms: 320 },
  ], { first: 900 });
  rec?.mark("ribbon-pulled");
}

/** Tear the paper in a few strokes, top left to right, the way a hand rips. */
export async function tear(page, box, rec) {
  const at = (fx, fy) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  const strokes = [
    [at(0.15, 0.20), at(0.45, 0.14), at(0.85, 0.06)],
    [at(0.10, 0.40), at(0.50, 0.32), at(0.92, 0.24)],
    [at(0.08, 0.60), at(0.50, 0.52), at(0.95, 0.42)],
    [at(0.10, 0.78), at(0.50, 0.70), at(0.95, 0.60)],
    [at(0.15, 0.92), at(0.55, 0.85), at(0.95, 0.78)],
  ];
  for (const [i, s] of strokes.entries()) {
    if (i >= 2 && (await isOpening(page))) break;
    rec?.mark(`tear-${i}`);
    await drag(page, s.map((p, j) => ({ ...p, ms: j ? 210 : undefined })), { first: i ? 380 : 600 });
    await sleep(300);
  }
  rec?.mark("torn");
}

/** True once the paper has come away: the "Now tear the paper" line is gone. */
export async function isOpening(page) {
  return page.evaluate(() => !document.body.innerText.includes("Now tear the paper"));
}

/** Gift 1, from the parcel on the table to the things in the box. The first seconds are also the hook. */
async function takeOpen() {
  const gift1 = process.env.OPEN_GIFT ?? readGifts().gift1;
  const b = await launch();
  const page = await (await newContext(b)).newPage();
  await page.goto(`${APP}/g/${gift1}`, { waitUntil: "networkidle" });
  await sleep(3000);
  const box = parcelBox(page);
  await moveTo(page, box.x + box.width * 1.15, box.y + box.height * 1.1, 50);
  const rec = new Recorder(page, path.join(TAKES, "open"));
  await rec.start();
  await sleep(1500);
  await pullRibbon(page, box, rec);
  await sleep(1300);
  await tear(page, box, rec);
  await moveTo(page, box.x + box.width * 1.4, box.y + box.height * 1.2, 900);
  await page.waitForFunction(() => document.querySelector('[aria-label$="Pick it up"]'), null, { timeout: 30000 });
  rec.mark("contents");
  await sleep(3500);
  try {
    await takeThingsOut(page, rec);
  } finally {
    await rec.stop();
  }
  await page.close();
  await b.close();
}

/** Scroll the page by `dy` in small wheel steps, like a trackpad. */
async function scrollBy(page, dy, ms = 900) {
  const steps = Math.round(ms / 16);
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, dy / steps);
    await sleep(16);
  }
}

/** Letter, a promise, the ticket: each picked up and used, with the page's real controls. */
export async function takeThingsOut(page, rec) {
  const dialog = page.getByRole("dialog");
  const putBack = async () => {
    await click(page, page.getByRole("button", { name: "Put it back" }), { ms: 500 });
    await dialog.waitFor({ state: "detached" }).catch(() => {});
    await sleep(600);
  };
  rec?.mark("letter");
  await click(page, page.getByRole("button", { name: /^Letter from .* Pick it up$/ }));
  await sleep(4200);
  rec?.mark("letter-read");
  await putBack();

  rec?.mark("coupon");
  await click(page, promisesOnTable(page));
  await sleep(1300);
  await tearCoupon(page, rec);
  await sleep(1800);
  await putBack();

  rec?.mark("ticket");
  await click(page, page.getByRole("button", { name: /tickets? .*Pick it up$|Pick it up$/ }).last());
  await sleep(1300);
  const foil = dialog.locator("canvas").first();
  const fb = await foil.boundingBox();
  const at = (fx, fy) => ({ x: fb.x + fb.width * fx, y: fb.y + fb.height * fy });
  rec?.mark("scratch");
  for (let r = 0; r < 5; r++) {
    const y = 0.15 + r * 0.18;
    await drag(page, [at(0.06, y), at(0.5, y - 0.08), at(0.94, y + 0.04)].map((p, j) => ({ ...p, ms: j ? 230 : undefined })), { first: r ? 220 : 500 });
    if (r >= 2 && !(await foil.isVisible().catch(() => false))) break;
  }
  rec?.mark("code-shown");
  await moveTo(page, fb.x + fb.width * 1.3, fb.y + fb.height * 1.6, 800);
  await sleep(3500);
}

/** The promise booklet on the table: the one thing to pick up that is not the letter, the photos or a ticket. */
function promisesOnTable(page) {
  return page
    .locator('[aria-label$="Pick it up"]')
    .filter({ hasNot: page.locator("canvas") })
    .and(page.locator(':not([aria-label^="Letter from"]):not([aria-label^="Photographs"]):not([aria-label^="' + GIFT.ticket.what + '"])'))
    .first();
}

/** Tear the first promise off the booklet: drag it sideways until it gives. */
async function tearCoupon(page, rec) {
  const row = page.getByRole("dialog").getByText(GIFT.promises[0]).first();
  const b = await row.boundingBox();
  rec?.mark("coupon-tear");
  await drag(page, [
    { x: b.x + 20, y: b.y + b.height / 2 },
    { x: b.x + b.width * 0.5, y: b.y + b.height / 2 + 8, ms: 350 },
    { x: b.x + b.width * 1.3, y: b.y + b.height / 2 + 30, ms: 380 },
  ], { first: 600 });
  rec?.mark("redeemed");
}

/** Gift 2: the recipient on the left, the sender's page on the right, both recorded at once. */
async function takeLive() {
  const gift2 = process.env.LIVE_GIFT ?? readGifts().gift2;
  const b = await launch();
  const left = await (await newContext(b, { w: 720, h: 810 })).newPage();
  const right = await (await newContext(b, { w: 720, h: 810 })).newPage();
  await right.goto(`${APP}/w/${gift2}`, { waitUntil: "networkidle" });
  await left.goto(`${APP}/g/${gift2}`, { waitUntil: "networkidle" });
  await sleep(3000);
  const box = parcelBox(left);
  await moveTo(left, box.x + box.width * 1.1, box.y + box.height * 1.2, 50);
  const recL = new Recorder(left, path.join(TAKES, "live-left"));
  const recR = new Recorder(right, path.join(TAKES, "live-right"));
  await Promise.all([recL.start(), recR.start()]);
  await sleep(1500);
  await pullRibbon(left, box, recL);
  await sleep(600);
  await tear(left, box, recL);
  await left.waitForFunction(() => document.querySelector('[aria-label$="Pick it up"]'), null, { timeout: 30000 });
  recL.mark("contents");
  await sleep(2500);
  await click(left, promisesOnTable(left));
  await sleep(1300);
  await tearCoupon(left, recL);
  await sleep(1800);
  await click(left, left.getByRole("button", { name: "Put it back" }), { ms: 500 });
  await sleep(900);
  await reply(left, recL);
  await sleep(3500);
  await Promise.all([recL.stop(), recR.stop()]);
  await b.close();
}

/** A reaction, then a short note, from the reply panel under the table. */
async function reply(page, rec) {
  const love = page.getByRole("button", { name: "Love", exact: true });
  await love.scrollIntoViewIfNeeded();
  await sleep(500);
  rec.mark("react");
  await click(page, love);
  await sleep(1800);
  rec.mark("note");
  await type(page, page.getByPlaceholder("Thank you. I love it."), "Sunday. Pancakes. I'm holding you to that.", { cps: 20 });
  await sleep(300);
  await click(page, page.getByRole("button", { name: "Send note" }));
  rec.mark("note-sent");
}

const takes = { make: takeMake, gift2: takeGift2, open: takeOpen, live: takeLive };
const main = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const which = process.argv[2] ?? "all";
if (main) for (const name of which === "all" ? Object.keys(takes) : [which]) {
  console.log(`take ${name}`);
  await takes[name]();
}
