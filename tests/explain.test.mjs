// The "Explain" walk-through: on a non-best move, step through the engine's best
// line move by move, then return with "Got it".
import { Chess } from "../vendor/chess.js";
import { moveLesson } from "../js/lessons.js";
import { suite, open, loadPgn, review } from "./lib/harness.mjs";

const t = suite("explain");
const { browser, page, errors } = await open();

// The knight on f3 guards d4. If it leaves, the rook can take without a recapture.
const position = new Chess("3r2k1/8/8/8/3Q4/5N2/P7/7K w - - 0 1");
const fenBefore = position.fen();
const played = position.move("Ne5");
const example = { ...played, fenBefore, fenAfter: position.fen(), showBetter: true,
  afterLine: ["d8d4"], bestLine: ["a2a3"], bestSan: "a3" };
const defense = moveLesson(example);
t.ok("checks the legal recapture supplied by a retained defender",
  /knight on f3.*Rxd4.*Nxd4/.test(defense.alternative), defense.alternative);
t.ok("invalid continuations give no invented lesson", !moveLesson({ ...example, afterLine: ["a1a8"] }));

const king = new Chess("5k2/3Q4/8/8/8/8/8/6K1 w - - 0 1");
const original = king.fen();
const queenMove = king.move("Qg4");
const control = moveLesson({ ...queenMove, fenBefore: original, fenAfter: king.fen(),
  showBetter: true, afterLine: ["f8e7"], bestSan: "Kg2", bestLine: ["g1g2"] });
t.ok("explains a denied king escape", /queen on d7 controls e7/.test(control.alternative));

// A short game with a clear blunder (3.Qxe5+) that has a better line.
await loadPgn(page, '[White "W"]\n[Black "B"]\n[Result "0-1"]\n\n' +
  '1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5 4. Bc4 Bc5 5. d3 Qh4 6. Nf3 Qxf2# 0-1');
await review(page, "12");

const barShown = () => page.evaluate(() => !document.getElementById("explainBar").classList.contains("hidden"));
const disabled = (id) => page.evaluate((i) => document.getElementById(i).disabled, id);

await page.click('.mv[data-ply="5"]');   // 3.Qxe5+ (a blunder)
await page.waitForTimeout(200);
t.ok("a non-best move offers a best-move suggestion",
  await page.evaluate(() => !document.getElementById("assessBest").classList.contains("hidden")), "assessBest hidden");

const why = await page.textContent("#consequence");
t.ok("names the attacking knight, queen and missing recapture",
  /knight from c6.*queen on e5.*no immediate recapture/.test(why), why);
const instead = await page.textContent("#alternative");
t.ok("explains why the alternative avoids losing the queen",
  /queen stays on h5/.test(instead), instead);
t.ok("offers an actionable lesson", /recapture/.test(await page.textContent("#takeaway")));
await page.click("#showReply");
t.ok("reply starts after the mistake", /Nxe5/.test(await page.textContent("#explainTxt")) &&
  /knight from c6/.test(await page.textContent("#readSub")));
t.ok("walkthrough marks the board", await page.locator("#board .arrows circle").count() === 1 &&
  await page.locator("#board .arrows polyline").count() === 1);
await page.click("#explainDone");
t.ok("closing the reply restores the lesson", await page.isVisible("#moveLesson") &&
  await page.locator("#board .arrows").count() === 0);
await page.click("#assessBest");         // -> Explain
await page.waitForTimeout(300);
t.ok("Explain opens the walk-through bar", await barShown(), "explainBar hidden");
const line = await page.evaluate(() => document.getElementById("explainTxt").textContent);
t.ok("the bar shows the line and an eval", /[+\-#]/.test(line) && line.replace(/[^A-Za-z]/g, "").length > 2, line);
t.ok("back is disabled on the first move", await disabled("explainPrev"), "prev not disabled at start");

const beforeStep = await page.textContent("#readSub");
await page.click("#explainNext");
t.ok("each step gets a fresh board description", beforeStep !== await page.textContent("#readSub"));        // step forward
await page.waitForTimeout(200);
t.ok("stepping forward enables the back button", !(await disabled("explainPrev")), "prev still disabled after a step");

await page.click("#explainDone");        // Got it
await page.waitForTimeout(200);
t.ok("Got it closes Explain and returns to the review", !(await barShown()), "explainBar still shown");
t.ok("the readout is back on the reviewed move",
  await page.evaluate(() => /Qxe5/.test(document.getElementById("readMove").textContent)),
  await page.evaluate(() => document.getElementById("readMove").textContent));

await page.click('.mv[data-ply="1"]');
t.ok("book move clears the lesson", !await page.isVisible("#moveLesson"));
await loadPgn(page, "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0");
await review(page, "12");
await page.setViewportSize({width: 375, height: 800});
await page.click('.mv[data-ply="6"]');
const mate = await page.textContent("#consequence");
t.ok("explains a Black mistake from White’s perspective", /White delivers checkmate with Qxf7#/.test(mate), mate);
t.ok("mobile lesson and actions fit without scrolling", await page.evaluate(() => {
  const card = document.querySelector(".coach");
  const fits = card.scrollHeight <= card.clientHeight + 1;
  const visible = document.getElementById("assessBest").getBoundingClientRect().bottom <= card.getBoundingClientRect().bottom;
  return fits && visible && document.documentElement.scrollWidth <= innerWidth;
}));
await page.locator(".coach").screenshot({path:"tests/tmp/lesson.png"});
t.ok("no uncaught page errors", errors.length === 0, errors.slice(0, 3).join(" || ") || "clean");

await browser.close();
t.finish();
