import { chromium } from "playwright";

const BASE = process.env.BASE || "http://localhost:8787";

const SHOT = new URL("./tmp/", import.meta.url).pathname;
const results = [];
const ok = (n, pass, d = "") => {
  results.push({ n, pass });
  console.log((pass ? "PASS " : "FAIL ") + n + (d ? "\n        -> " + d : ""));
};

const browser = await chromium.launch();
// A real laptop screen — the case the user complained about.
const page = await browser.newPage({ viewport: { width: 1440, height: 820 } });
await page.route(/(explorer|tablebase)\.lichess\.ovh/, (r) => r.abort());  // stay offline: no live explorer calls

// The import card folds away once a game is open; reopen it before touching it.
async function openImport(p = page) {
  if (await p.locator("#impBar").isVisible().catch(() => false)) {
    await p.click("#impToggle");
    await p.waitForTimeout(80);
  }
}

const errs = [];
page.on("pageerror", (e) => errs.push(e.message));

await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForFunction(() => document.getElementById("engineStatus").textContent === "ready",
  null, { timeout: 60000 });

await openImport();
await page.click("#loadSample");
await page.waitForTimeout(500);

ok("no page errors on load (summary element exists again)", errs.length === 0,
  errs.slice(0, 2).join(" || ") || "clean");

const moves = await page.locator(".mv:not(.empty)").count();
ok("the moves list is actually populated", moves === 103, moves + " moves");

// The resizable desktop layout keeps moves in the middle and statistics on the right.
const placement = await page.evaluate(() => {
  const rect = selector => document.querySelector(selector).getBoundingClientRect();
  const review = rect(".review"), moves = rect(".movescard"), legend = rect("#legend");
  return moves.top >= review.bottom && moves.top - review.bottom < 24 &&
    moves.left === review.left && moves.left >= rect(".boardcard").right &&
    legend.left >= moves.right && legend.height > 0;
});
ok("moves sit directly below review, between board and visible move guide", placement);

// The thing the user actually cares about: is the moves list on screen at the
// same time as the board, without scrolling?
const geom = await page.evaluate(() => {
  const b = document.getElementById("board").getBoundingClientRect();
  const m = document.getElementById("movelist").getBoundingClientRect();
  return {
    boardTop: Math.round(b.top), boardBottom: Math.round(b.bottom),
    movesTop: Math.round(m.top), movesBottom: Math.round(m.bottom),
    vh: window.innerHeight,
  };
});
const bothVisible = geom.movesTop < geom.vh && geom.boardTop < geom.vh;
ok("board and moves are both on screen at once (no scrolling to step)", bothVisible,
  "board " + geom.boardTop + "-" + geom.boardBottom +
  ", moves " + geom.movesTop + "-" + geom.movesBottom + ", viewport " + geom.vh);

// Review, then check the overlap bug and the strip
await page.selectOption("#depthSel", "12");
await page.click("#reviewBtn");
await page.waitForSelector("#summary:not(.hidden)", { timeout: 300000 });

const strip = await page.evaluate(() => {
  const s = document.getElementById("accStrip");
  return { hidden: s.classList.contains("hidden"), text: s.textContent.replace(/\s+/g, " ").trim() };
});
ok("accuracy headline stays up top next to the board", !strip.hidden && /%/.test(strip.text),
  JSON.stringify(strip.text));

// Each side gets its rough game-rating estimate under the accuracy — as a provisional
// BAND (lo–hi), not a lone number, since one game cannot pin a rating.
const est = await page.evaluate(() =>
  [...document.querySelectorAll("#accStrip .a .est")].map((e) => e.textContent));
ok("both players get a provisional game-rating band",
  est.length === 2 && est.every((t) => /≈ \d{3,4}–\d{3,4}/.test(t) && /provisional/i.test(t)),
  est.join(" | ") || "none");

ok("standalone coaching summary removed", !await page.locator("#coachCard").count());
ok("games without clocks default to breakdown and disable timing",
  await page.isVisible("#gameStats #counts") && await page.isDisabled("#showTiming"));

// The breakdown marks are SVGs (font glyphs sat off-centre, each in its own way).
const glyphs = await page.evaluate(() => ({
  breakdown: document.querySelectorAll("#counts .g svg.clsglyph").length,
  legend: document.querySelectorAll("#legend .g svg.clsglyph").length,
}));
ok("all 9 breakdown and legend marks are drawn as SVGs",
  glyphs.breakdown === 9 && glyphs.legend === 9, JSON.stringify(glyphs));

const stats = await page.evaluate(() => {
  const graph = document.querySelector("#graphCard").getBoundingClientRect();
  return ["graphCard", "timeCard", "summary", "phases"].every(id =>
    document.getElementById(id).closest(".rightcol")) &&
    graph.left >= document.querySelector(".movescard").getBoundingClientRect().right &&
    graph.height > 0 && !document.querySelector("#legend").getClientRects().length;
});
ok("review statistics replace the guide to the right of the moves", stats);

// THE OVERLAP: does any SAN visually collide with its classification glyph?
const overlaps = await page.evaluate(() => {
  const bad = [];
  for (const mv of document.querySelectorAll(".mv:not(.empty)")) {
    const san = mv.querySelector(".san"), cg = mv.querySelector(".cg");
    if (!san || !cg) continue;
    const a = san.getBoundingClientRect(), b = cg.getBoundingClientRect();
    if (a.right > b.left + 0.5) bad.push(san.textContent + " over " + cg.textContent);
  }
  return bad;
});
ok("no move text overlaps its classification glyph", overlaps.length === 0,
  overlaps.length ? overlaps.slice(0, 5).join(", ") : "0 collisions across all 103 moves");

// Font size readable
const fs = await page.evaluate(() =>
  getComputedStyle(document.querySelector(".mv .san")).fontSize);
ok("move text is a readable size", parseFloat(fs) >= 14, fs);

const noOverflow = await page.evaluate(() =>
  document.documentElement.scrollWidth <= document.documentElement.clientWidth);
ok("still no horizontal overflow", noOverflow);

await page.screenshot({ path: SHOT + "layout-laptop.png" });

await page.setViewportSize({width:1366,height:768});
await page.evaluate(() => window.scrollTo(0,0));
const engineBox = () => page.locator("#live").boundingBox();
const movesBox = await engineBox();
await page.click("#showMoments");
const momentsBox = await engineBox();
ok("live engine stays fully visible in both move views at laptop size",
  movesBox.y === momentsBox.y && momentsBox.y + momentsBox.height <= 768 &&
  await page.evaluate(() => window.scrollY === 0));
await page.click("#showMoves");
await page.click("#jumpError");
const firstError = await page.evaluate(() => window.__moves.findIndex(m => ["mistake", "blunder"].includes(m.cls)) + 1);
ok("shortcut opens the first mistake below the board",
  await page.isVisible(".boardcard + .coach #moveLesson") &&
  Number(await page.getAttribute(".mv.active", "data-ply")) === firstError);
await page.click("#jumpError");
ok("shortcut advances to another mistake", Number(await page.getAttribute(".mv.active", "data-ply")) > firstError);

// Narrow column: the overlap case from the user's zoomed screenshot
const selected = await page.getAttribute(".mv.active", "data-ply");
await page.setViewportSize({ width: 900, height: 820 });
await page.waitForSelector(".boardcard + .coach #moveLesson");
ok("tablet keeps the selected move and lesson under the board",
  await page.getAttribute('.mv[aria-current="step"]', 'data-ply') === selected);
await page.waitForTimeout(400);
const overlapsNarrow = await page.evaluate(() => {
  const bad = [];
  for (const mv of document.querySelectorAll(".mv:not(.empty)")) {
    const san = mv.querySelector(".san"), cg = mv.querySelector(".cg");
    if (!san || !cg) continue;
    const a = san.getBoundingClientRect(), b = cg.getBoundingClientRect();
    if (a.right > b.left + 0.5) bad.push(san.textContent);
  }
  return bad;
});
ok("no overlap in a narrow column either", overlapsNarrow.length === 0,
  overlapsNarrow.length ? overlapsNarrow.slice(0, 5).join(", ") : "0 collisions");
await page.screenshot({ path: SHOT + "layout-narrow.png" });

for (const width of [390, 320]) {
  await page.setViewportSize({ width, height: 844 });
  ok("coach follows the board at " + width + "px", await page.isVisible(".boardcard + .coach #moveLesson"));
  const fits = await page.evaluate(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect();
    const board = rect("#board"), review = rect(".review"), moves = rect(".movescard");
    return document.documentElement.scrollWidth <= innerWidth &&
      Math.abs(board.width - board.height) < 1 && board.width > 220 &&
      board.bottom <= review.top && review.bottom <= moves.top &&
      rect("#retryStart").width > 0 && rect("#retrySide").right <= review.right &&
      rect(".modetab:last-child").right <= innerWidth;
  });
  ok("board, review controls and moves fit at " + width + "px", fits);
}

ok("no uncaught errors at the end", errs.length === 0, errs.slice(0, 2).join(" || ") || "clean");

await browser.close();
const failed = results.filter((r) => !r.pass);
console.log("\n===== " + (results.length - failed.length) + "/" + results.length + " passed =====");
if (failed.length) process.exit(1);
