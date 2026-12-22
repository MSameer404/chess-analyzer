import { suite, open } from "./lib/harness.mjs";
const t = suite("stable layout");
const {browser,page,errors} = await open({viewport:{width:1366,height:768}});
await page.click("#loadSample");
await page.selectOption("#depthSel","12");
const geometry = () => page.evaluate(() => {
  const selectors = ["#board",".boardcard",".coach",".review","#reviewBtn",".movescard",
    "#showMoves","#live","#graphCard",".sharebar","#gameStats:not(.hidden),.rightcol:has(#gameStats.hidden) .legendcard"];
  return selectors.map(selector => {
    const el = document.querySelector(selector);
    const r = el.getBoundingClientRect();
    return [Math.round(r.left), Math.round(r.top + scrollY), Math.round(r.width), Math.round(r.height)];
  });
});
let baseline = await geometry();
async function stable(label) {
  const current = await geometry();
  const changed = current.map((box,i)=>box.some((v,j)=>Math.abs(v-baseline[i][j])>1)?[i,baseline[i],box]:null).filter(Boolean);
  t.ok(label,!changed.length,JSON.stringify(changed));
}
await page.click("#reviewBtn");
await page.waitForSelector("#progress:not(.hidden)");
await stable("starting analysis preserves panel bounds");
await page.waitForSelector("#summary:not(.hidden)",{timeout:90000});
await stable("analysis results preserve panel bounds");
await page.click("#jumpError");
await page.click("#showMoments");
await page.click("#showPhases");
await page.selectOption("#linesSel","4");
await page.waitForTimeout(450);
await stable("long lesson, filters and four lines preserve panel bounds");
await page.click("#showMoves");
await page.click("#bStart");
await page.locator('#board [data-sq="e2"]').dragTo(page.locator('#board [data-sq="e4"]'));
await page.waitForSelector("#returnGame");
await stable("exploration keeps board and controls in place");
await page.click("#returnGame");
for (const width of [900,375,320]) {
  await page.setViewportSize({width,height:820});
  await page.waitForTimeout(200);
  baseline = await geometry();
  await page.click("#jumpError");
  await page.click("#showMoments");
  await stable("stable at "+width+"px");
  await page.click("#showMoves");
  await page.click("#bStart");
  t.ok("fits "+width+"px", await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
}
// Check the action buttons as well as the card: a clipped lesson could
// otherwise pass the viewport test while still needing an inner scroll.
let previous = 0;
for (const [width,height] of [[320,640],[375,740],[390,844],[900,820],[1280,720],[1366,768],[1440,900]]) {
  await page.setViewportSize({width,height});
  await page.waitForTimeout(120);
  const result = await page.evaluate(() => {
    window.scrollTo(0,0);
    const board = document.getElementById("board");
    const coach = document.querySelector(".coach");
    const size = board.offsetWidth;
    const bad = [];
    window.__moves.forEach((move,i) => {
      if (!move.showBetter) return;
      document.querySelector('.mv[data-ply="' + (i+1) + '"]').click();
      const box = coach.getBoundingClientRect();
      const actions = document.getElementById("assessBest").getBoundingClientRect();
      if (box.bottom > innerHeight || actions.bottom > box.bottom || coach.scrollHeight > coach.clientHeight + 1 ||
          board.offsetWidth !== size || board.offsetHeight !== size || window.scrollY !== 0) bad.push(move.san);
    });
    return {bad,size};
  });
  t.ok("complete lessons fit at " + width + "×" + height, !result.bad.length, JSON.stringify(result));
  if (width >= 1280) {
    t.ok("board grows with desktop height", result.size > previous);
    previous = result.size;
  }
}
t.ok("no browser errors",!errors.length,errors.join());
await browser.close();
t.finish();
