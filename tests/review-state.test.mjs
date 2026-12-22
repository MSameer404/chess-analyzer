import { suite, open, loadPgn, review } from "./lib/harness.mjs";
const t = suite("review state");
const {browser,page,errors} = await open();
await page.click("#loadSample");
await page.selectOption("#depthSel","16");
await page.click("#reviewBtn");
await page.waitForSelector("#progress:not(.hidden)");
t.ok("depth locked during analysis",await page.isDisabled("#depthSel"));
await loadPgn(page,"1. d4 d5 2. c4 e6 *");
await page.waitForSelector("#reviewBtn:enabled");
t.ok("changing games retires old review",!await page.isVisible("#summary") &&
  !await page.isVisible("#progress") && await page.isEnabled("#depthSel"));
await review(page);
t.ok("new review only uses the replacement moves",await page.evaluate(()=>window.__moves.length===4 && window.__moves[0].san==="d4"));
await page.click('[data-mode="solo"]');
await page.click("#bPrev");
await page.locator('#board [data-sq="e7"]').dragTo(page.locator('#board [data-sq="e4"]'));
await page.click("#bEnd");
t.ok("illegal branch preserves continuation",await page.isVisible('.mv.active[data-ply="4"]'));
await page.click("#bPrev");
await page.locator('#board [data-sq="c7"]').dragTo(page.locator('#board [data-sq="c6"]'));
t.ok("legal edit clears old coaching", !await page.isVisible("#coachCard") && !await page.isVisible("#summary") &&
  !await page.isVisible("#moments") && await page.textContent(".mv.active .san")==="c6");
t.ok("no page errors",!errors.length,errors.join());
await browser.close();
t.finish();
