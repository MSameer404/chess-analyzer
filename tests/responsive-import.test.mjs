// Check the import layout independently of third-party availability.
import { suite, open } from "./lib/harness.mjs";

const t = suite("responsive-import");
const { browser, page, errors } = await open();
const archive = "https://api.chess.com/pub/player/example/games/2026/01";
const game = {
  url: "https://www.chess.com/game/live/123456789", rules: "chess",
  white: { username: "Example", rating: 1400, result: "win" },
  black: { username: "LongOpponentName", rating: 1420, result: "resigned" },
  pgn: '[White "Example"]\n[Black "LongOpponentName"]\n\n1. e4 e5 2. Nf3 Nc6 1-0',
};
await page.route("https://api.chess.com/**", route => route.fulfill({
  json: route.request().url() === archive ? { games: [game] } : { archives: [archive] },
}));
async function checkLayout(width) {
  await page.setViewportSize({ width, height: 820 });
  const fits = await page.evaluate(() => {
    const fields = ["userInput", "pgnInput", "fenInput", "loadUser", "loadSample", "loadFen"];
    return document.documentElement.scrollWidth <= innerWidth && fields.every(id => {
      const rect = document.getElementById(id).getBoundingClientRect();
      return rect.width > 40 && rect.left >= 0 && rect.right <= innerWidth;
    });
  });
  t.ok("all import methods fit at " + width + "px", fits);
}
for (const width of [1440, 1024, 768, 320]) await checkLayout(width);
await page.fill("#userInput", "Example");
await page.click("#loadUser");
await page.waitForSelector(".grow");
await checkLayout(320);
await page.click(".grow");
t.ok("choosing a game folds the form", await page.isVisible("#impBar") && !await page.isVisible("#impBody"));
t.ok("loaded game has four moves", await page.locator(".mv:not(.empty)").count() === 4);
await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
await page.click("#shareBtn2");
await page.waitForSelector("#shareNote:not(.hidden)");
const link = await page.evaluate(() => navigator.clipboard.readText());
t.ok("phone share control copies the imported game link", /#g=cc:123456789:example/i.test(link));
await page.click("#impToggle");
await checkLayout(1440);
t.ok("no page errors", !errors.length, errors.join(", "));
await browser.close();
t.finish();
