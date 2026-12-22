import { suite, open, loadPgn, review } from "./lib/harness.mjs";
import { criticalMoments, momentLabel } from "../js/moments.js";

const t = suite("moments");
const samples = [5,12,23,42,9,80,4,42].map((loss,i) => ({
  loss, color: i%2 ? "b" : "w", san:"a4", bestSan:"e4", showBetter:true,
}));
t.ok("top five, stable ties, original plies", criticalMoments(samples).map(x=>x.ply).join() === "6,4,8,3,2");
t.ok("filters before ranking", criticalMoments(samples,"w").map(x=>x.ply).join() === "3,5,1");
t.ok("ignores small losses and missing alternatives", !criticalMoments([samples[6], {...samples[5],bestSan:null}]).length);
t.ok("handles a Black advantage reversal", momentLabel({color:"b",bestCpWhite:-200,cpWhite:150})==="Advantage changed sides");
const {browser,page,errors}=await open();
await loadPgn(page,"1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5 4. Bc4 Bc5 5. d3 Qh4 6. Nf3 Qxf2# 0-1");
await review(page);
await page.click("#showMoments");
await page.click('#moments [data-side="w"]');
const row=page.locator('.moment[data-ply="5"]');
t.ok("shows the queen loss and best move", /Qxe5.*White.*Better/.test(await row.textContent()));
await row.click();
t.ok("selecting a moment opens the matching lesson", await page.locator('.mv.active[data-ply="5"]').count() === 1 &&
  await page.isVisible("#showReply") && await row.getAttribute("aria-current")==="step");
await page.click("#showMoves");
t.ok("moves restores the selected ply", await page.isVisible('.mv.active[data-ply="5"]') && !await page.isVisible("#moments"));
await page.click("#showMoments");
t.ok("switching preserves the filter", await page.getAttribute('#moments [data-side="w"]',"aria-pressed")==="true");
await page.click("#assessBest");
t.ok("opens the stronger line",await page.isVisible("#explainBar"));
await page.click("#explainDone");
await page.setViewportSize({width:320,height:760});
t.ok("fits on phone",await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
await page.click('#moments [data-side="b"]');
t.ok("white mistakes disappear", !await row.count());
await loadPgn(page,"1. d4 d5 2. c4 e6 *");
t.ok("loading a game clears the old panel", !await page.isVisible("#moments") && !await page.locator(".moment").count());
await review(page);
await page.click("#showMoments");
t.ok("clean game has an empty state", /No missed moves/.test(await page.textContent("#momentHint")));
t.ok("no browser errors",!errors.length,errors.join());
await browser.close();
t.finish();
