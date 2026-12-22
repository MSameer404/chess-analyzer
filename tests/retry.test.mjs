import { suite, open, loadPgn, review } from "./lib/harness.mjs";

const t = suite("retry");
const { browser, page, errors } = await open();
const game = '1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5 4. Bc4 Bc5 5. d3 Qh4 6. Nf3 Qxf2# 0-1';
const square = name => page.locator('#retryBoard [data-sq="' + name + '"]');
const board = () => page.locator("#board").innerHTML();
await loadPgn(page, game);
await review(page);
const moves = await page.evaluate(() => window.__moves.filter(m =>
  m.color === "w" && ["mistake", "blunder"].includes(m.cls) && m.bestFrom));
await page.selectOption("#retrySide", "w");
const original = await board();
await page.click("#retryStart");
await page.keyboard.press("ArrowRight");
t.ok("no solution highlighted", await page.locator("#retryBoard .hl,#retryBoard .sel").count() === 0);
const first = moves[0];
await square(first.from).click();
await square(first.to).click();
t.ok("original mistake can be retried", (await page.textContent("#retryMessage")).includes("Try again"));
await page.click("#retryHint");
t.ok("hint selects best piece", await square(first.bestFrom).evaluate(s => s.classList.contains("sel")));
await square(first.bestTo).click();
t.ok("accepts best move", (await page.textContent("#retryMessage")).includes("Correct!"));
for (let i = 1; i < moves.length; i++) {
  await page.click("#retryNext");
  await page.click("#retryReveal");
}
t.ok("revealed answers do not count", (await page.textContent("#retryNext")).includes("1 of " + moves.length));
await page.click("#retryNext");
t.ok("game unchanged", original === await board());
await page.setViewportSize({ width: 375, height: 740 });
await page.click("#retryStart");
await square(first.bestFrom).dragTo(square(first.bestTo));
t.ok("drag solves on narrow board", (await page.textContent("#retryMessage")).includes("Correct!"));
await page.keyboard.press("Escape");
await loadPgn(page, "1. d4 d5 *");
t.ok("new game clears practice", !await page.isVisible("#retryStart"));
// A crafted review makes underpromotion deterministic across engine versions.
await page.evaluate(async () => {
  const { setupRetry } = await import("/js/retry.js");
  setupRetry()([{ cls: "blunder", color: "b", moveNo: 42, san: "Kh7",
    fenBefore: "7k/8/8/8/8/8/p7/7K b - - 0 42", bestFrom: "a2", bestTo: "a1", bestPromo: "n" }]);
});
await page.click("#retryStart");
t.ok("Black plays from the bottom", await page.locator("#retryBoard .sq").first().getAttribute("data-sq") === "h1");
for (const piece of ["q", "n"]) {
  await square("a2").click();
  await square("a1").click();
  await page.click('#retryPromo [value="' + piece + '"]');
  t.ok("checks promotion to " + piece, (await page.textContent("#retryMessage")).includes(piece === "q" ? "Try again" : "Correct!"));
}
t.ok("no page errors", !errors.length, errors.join(", "));
await browser.close();
t.finish();
