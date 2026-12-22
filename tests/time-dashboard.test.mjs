import { suite, open, loadPgn, review } from "./lib/harness.mjs";
import { control, timeStats } from "../js/time.js";

const t = suite("time dashboard");
const {browser,page,errors} = await open();
const pgn = `[White "Alice"]
[Black "Bob"]
[TimeControl "300+2"]

1. e4 {[%clk 0:04:58]} e5 {[%clk 0:04:59]}
2. Qh5 {[%clk 0:04:50]} Nc6 {[%clk 0:00:20]}
3. Qxe5+ {[%clk 0:04:51]} Nxe5 {[%clk 0:00:18]} 0-1`;
const value = (name, col=0) => page.locator("#timeDashboard tr").filter({hasText:name}).locator("td").nth(col).innerText();
await loadPgn(page,pgn);
t.ok("increment credited per turn", await value("Time used")==="0:15" && await value("Average")==="5.0s");
t.ok("last clock is per side", await value("Last clock",1)==="0:18");
t.ok("longest think is interactive", await value("Longest think")==="0:10");
await page.locator("#timeDashboard button").first().click();
t.ok("jumps to matching move",await page.isVisible('.mv.active[data-ply="3"]'));
const chart = page.locator("#timeGraph");
const width = (await chart.boundingBox()).width;
await chart.click({position:{x:width * 0.02, y:40}});
t.ok("first bar selects move one, not start",await page.isVisible('.mv.active[data-ply="1"]'));
await chart.click({position:{x:width * 0.86, y:40}});
t.ok("selected bar reports exact elapsed time", /Nxe5.*4.0s/.test(await page.textContent("#timeReading")));
t.ok("left half of last bar selects final move",await page.isVisible('.mv.active[data-ply="6"]'));
await review(page);
t.ok("rushed queen loss flagged",await value("Rushed mistakes")==="1");
t.ok("pressure measured before moving", /% \(1\)/.test(await value("Pressure accuracy",1)) && await value("Pressure accuracy")==="—");
await page.locator("#timeDashboard tr").filter({hasText:"Rushed mistakes"}).locator("button").click();
t.ok("rushed mistake opens coach",await page.isVisible("#showReply") && await page.isVisible('.mv.active[data-ply="5"]'));
await page.locator("#timeCard").screenshot({path:"tests/tmp/time-dashboard.png"});
await page.setViewportSize({width:320,height:780});
t.ok("phone layout fits",await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
await loadPgn(page,pgn.replace("0:04:51","0:04:01"));
await review(page);
t.ok("cached engine review uses new clocks",await page.evaluate(()=>window.__fromCache) && await value("Time used")==="1:05" && await value("Rushed mistakes")==="0");
await loadPgn(page,pgn.replace("{[%clk 0:04:50]}",""));
t.ok("missing middle time never counted twice",await value("Timed moves")==="1/3" && await value("Time used")==="0:04");
await loadPgn(page,"1. e4 e5 *");
t.ok("no clocks hides dashboard",!await page.isVisible("#timeCard"));
const forced = timeStats([{color:"w",spent:30,fenBefore:"7k/8/8/8/8/8/1q6/K7 w - - 0 1"}],"w",control("300"));
t.ok("long forced moves require one legal move",forced.forced.length===1);
t.ok("no page errors",!errors.length,errors.join());
await browser.close();
t.finish();
