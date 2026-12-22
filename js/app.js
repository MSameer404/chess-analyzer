import { attachClocks, renderTimeDashboard } from "./time.js?v=42";
import { criticalMoments, momentLabel } from "./moments.js?v=41";
import { moveLesson, describeStep } from "./lessons.js?v=40";
import { setupRetry } from "./retry.js?v=40";
import { Chess } from "../vendor/chess.js?v=36";
import { Engine } from "./engine.js?v=36";
import { renderBoard } from "./board.js?v=36";
import { phaseOf, reviewGame, detectOpening, CLASSES, CLASS_ORDER, winPct, MATE_CP } from "./review.js?v=50";
import { rollup } from "./motifs.js?v=36";
import { reviewKey, getCached, putCached } from "./cache.js?v=39";
import { glyphSvg } from "./glyphs.js?v=36";
import { fetchGames, fetchGameByUrl, playerSide, outcomeFor, refToToken, tokenToUrl }
  from "./onlinegames.js?v=36";
import { lookupPosition, RATING_BANDS } from "./explorer.js?v=36";
import { gridToFen } from "./position.js";

const DEFAULT_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

// The game the app opens with (barab0s1k vs Niknerf, the one that started this project).
const SAMPLE_PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.07.10"]
[White "barab0s1k"]
[Black "Niknerf"]
[Result "1-0"]
[WhiteElo "900"]
[BlackElo "308"]
[ECO "C46"]
[Termination "barab0s1k won on time"]

1. e4 e5 2. Nc3 Nc6 3. Nf3 Nf6 4. d4 exd4 5. Nxd4 Bb4 6. Nxc6 bxc6 7. Bd3 d5
8. exd5 O-O 9. O-O cxd5 10. Bg5 c6 11. Qf3 Bd6 12. Rae1 Rb8 13. b3 Bb4 14. Qg3 Be6
15. Qh4 h6 16. Bxh6 gxh6 17. Qxh6 Bxc3 18. Rxe6 Ne4 19. Rxe4 dxe4 20. Bxe4 f5
21. Bxf5 Rf7 22. Be6 Qf6 23. Bxf7+ Kxf7 24. Qh5+ Kg8 25. Qg4+ Kf8 26. Rd1 c5
27. Rd5 Re8 28. g3 Re5 29. Rd3 Ke7 30. Qd7+ Kf8 31. Qg4 Ke7 32. Qa4 Re1+
33. Kg2 Bd4 34. Qxa7+ Kf8 35. Qa8+ Kg7 36. Rf3 Qe6 37. Qf8+ Kg6 38. h4 c4
39. bxc4 Qxc4 40. h5+ Kh7 41. Rf7+ Qxf7 42. Qxf7+ Bg7 43. a4 Rd1 44. Qg6+ Kh8
45. Qe8+ Kh7 46. a5 Ra1 47. Qg6+ Kh8 48. a6 Be5 49. Qe8+ Kh7 50. Qxe5 Rxa6
51. Qc7+ Kh6 52. Qf7 1-0`;

// How deep the live panel searches before it stops. It is a ceiling, not a target:
// the search converges here and the worker goes idle, instead of running forever and
// holding a core at ~90% for as long as the tab is open. Deeper than the default
// review depth (14), and reached in a couple of seconds. See docs/NOTES.md.
const LIVE_DEPTH = 20;

const state = {
  engine: null, booted: false,
  headers: {}, moves: [], startFen: DEFAULT_FEN,
  ply: 0, flip: false,
  reviewed: false, reviewing: false, cancel: { cancelled: false },
  // Depth 16, not 14. The engine pool made the review ~3.5x faster, and the honest way
  // to spend that is on depth rather than on finishing sooner: depth is the one lever
  // that genuinely improves the analysis. A depth-16 review now costs less wall-clock
  // than a depth-14 one did before the pool.
  live: true, reviewDepth: 16, liveLines: 2,
  explore: null, selected: null,
  sound: true, opening: null,
  // The Chess.com / Lichess account whose games are listed, and which one is open.
  acct: { site: "chesscom", user: "", games: [], activeId: null, loading: false },
  // Where the open game came from, when it came from one of the sites. Lets a
  // share link point at the game instead of carrying its whole PGN.
  source: null,
  hasClocks: false,
  // Right-click annotations (like Chess.com): arrows and single-square marks the
  // user draws. Cleared on any left interaction or navigation. arrowPreview is
  // the transient one that follows the cursor mid-drag.
  userArrows: [], userMarks: [], arrowPreview: null,
  // The "Explain" walk-through: { ply, base, line:[uci], sans:[san], idx, eval, title }.
  explain: null,
  editor: null,          // { grid, stm, flip, brush } while the position editor is open
};
state.explorerBand = "club";   // which rating band the opening explorer shows
try {
  state.sound = localStorage.getItem("ca_sound") !== "0";
  state.acct.site = localStorage.getItem("ca_site") || "chesscom";
  state.acct.user = localStorage.getItem("ca_user") || "";
  state.explorerBand = localStorage.getItem("ca_explorer_band") || "club";
} catch (e) { /* private mode */ }

const $ = (id) => document.getElementById(id);
const el = {};
["board","evalFill","evalNum","engineStatus","pgnInput","fenInput","depthSel","linesSel",
 "movelist","summary","counts","motifNote","hdrTitle","hdrMeta",
 "pWName","pBName","pWElo","pBElo","reviewBtn","reviewError","progress","progressBar","progressTxt","readGlyph",
 "readMove","readSub","live","liveToggle","liveEval","liveDepth","liveLinesBox","exploreBar","phases","phaseRows",
 "exploreTxt","explainBar","explainTxt","explainPrev","explainNext","explainDone","engineName","capW","capB","assessBox",
 "assessNote","assessBest","graphCard","evalGraph","openingName","soundToggle","shareBtn",
 "siteSel","userInput","loadUser","acctMsg","gameList",
 "shareNote","timeCard","timeChartCard","timeGraph","timeNote","accStrip",
 "impBar","impBody","impBarTxt","impToggle",
 "explorerCard","explorerTitle","explorerRating","explorerBody","explorerNote",
 "editorCard","editorBoard","palette","edWhite","edBlack","edFlip","edClear","edStart","edAnalyze","edCancel","edErr","editNote",
 "scanBtn"]
  .forEach((k) => (el[k] = $(k)));

// ---------- helpers ----------
function fmtEval(cp, mate) {
  if (mate != null) return (mate > 0 ? "#" : "#-") + Math.abs(mate);
  // checkmate already on the board: the game is over, so show the result
  if (Math.abs(cp || 0) >= MATE_CP) return cp > 0 ? "1-0" : "0-1";
  const v = (cp || 0) / 100;
  return (v > 0 ? "+" : "") + v.toFixed(2);
}
function wpFromNode(cp, mate) {
  if (mate != null) return mate > 0 ? 100 : 0;
  return winPct(cp || 0);
}
function currentFen() {
  if (state.explore) return state.explore.chess.fen();
  return state.ply === 0 ? state.startFen : state.moves[state.ply - 1].fenAfter;
}
function pvToSan(fen, uciList, max = 12) {
  const c = new Chess(fen);
  const out = [];
  for (const u of uciList.slice(0, max)) {
    try {
      const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u.slice(4, 5) || undefined });
      if (!m) break;
      out.push(m.san);
    } catch (e) { break; }
  }
  return out;
}
function formatPvSan(fen, sans) {
  const stmWhite = fen.split(" ")[1] === "w";
  let n = parseInt(fen.split(" ")[5] || "1", 10);
  let s = "", white = stmWhite;
  sans.forEach((san, i) => {
    if (white) s += (i ? " " : "") + n + ". " + san;
    else { s += (i === 0 ? n + "... " : " ") + san; n++; }
    white = !white;
  });
  return s;
}

// ---------- sounds (synthesized with WebAudio, no audio files) ----------
let audioCtx = null;
function audio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
  }
  if (audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}
function blip({ freq = 240, dur = 0.08, gain = 0.13, noisy = false }) {
  if (!state.sound) return;
  const ctx = audio();
  if (!ctx) return;
  const t = ctx.currentTime;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(ctx.destination);
  if (noisy) { // capture: short filtered noise burst
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass"; f.frequency.value = freq * 3;
    src.connect(f); f.connect(g); src.start(t); src.stop(t + dur);
  } else {     // move: soft pitch-dropping thock
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + dur);
    o.connect(g); o.start(t); o.stop(t + dur);
  }
}
function playMoveSound(mv) {
  if (!mv) return;
  const san = mv.san || "";
  if (san.includes("#")) return blip({ freq: 500, dur: 0.18, gain: 0.16 });
  if (san.includes("+")) return blip({ freq: 420, dur: 0.10, gain: 0.14 });
  if (san.includes("x") || mv.captured) return blip({ freq: 200, dur: 0.10, gain: 0.18, noisy: true });
  if (san.startsWith("O-O")) return blip({ freq: 175, dur: 0.12, gain: 0.15 });
  blip({ freq: 240, dur: 0.075, gain: 0.12 });
}

// A short synthesized fanfare for the two rare classes, to go with the on-board
// flourish. Brilliant is a bright rising arpeggio with a high sparkle; Great is
// a warm two-note chime. Built with WebAudio like the move sounds — no files.
function celebrateSound(cls) {
  if (!state.sound || (cls !== "brilliant" && cls !== "great")) return;
  const ctx = audio();
  if (!ctx) return;
  const t0 = ctx.currentTime;
  const chime = (freq, at, dur, gain, type) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(at); o.stop(at + dur + 0.02);
  };
  if (cls === "brilliant") {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => chime(f, t0 + i * 0.075, 0.32, 0.16, "triangle"));
    chime(1567.98, t0 + 0.26, 0.5, 0.09, "sine");   // shimmer on top
  } else {
    chime(523.25, t0, 0.34, 0.15, "sine");
    chime(783.99, t0 + 0.1, 0.42, 0.15, "sine");     // up a fifth
  }
}

// ---------- share link ----------
let chipTimer = null;
function flashChip(msg) {
  el.engineStatus.textContent = msg;
  clearTimeout(chipTimer);
  chipTimer = setTimeout(() => {
    el.engineStatus.textContent = state.booted ? "ready" : "starting…";
  }, 1800);
}
// gzip <-> URL-safe base64, so a pasted-PGN link isn't thousands of characters.
const b64url = {
  from: (bytes) => {
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  to: (s) => {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  },
};
async function gzip(text) {
  if (!window.CompressionStream) return null;
  const s = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return b64url.from(new Uint8Array(await new Response(s).arrayBuffer()));
}
async function gunzip(token) {
  const s = new Blob([b64url.to(token)]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(s).text();
}

// Shortest link that can reopen what's on screen:
//   #g=  a pointer to the game on Chess.com / Lichess  (~70 chars)
//   #z=  the PGN, gzipped                              (~1/3 of raw)
//   #pgn= / #fen=  the older formats, still read below
async function buildShareLink() {
  const base = location.origin + location.pathname;
  const token = state.source ? refToToken(state.source) : null;
  if (token) return base + "#g=" + token;

  const pgn = el.pgnInput.value.trim();
  if (state.moves.length && pgn) {
    const z = await gzip(pgn);
    if (z) return base + "#z=" + z;
    return base + "#pgn=" + btoa(unescape(encodeURIComponent(pgn)));
  }
  if (state.startFen && state.startFen !== DEFAULT_FEN) {
    return base + "#fen=" + encodeURIComponent(state.startFen);
  }
  return base;
}
async function copyShareLink() {
  const url = await buildShareLink();
  try {
    await navigator.clipboard.writeText(url);
    flashChip("link copied");
    flashShare("Link copied ✓");
  } catch (e) {
    window.prompt("Copy this link:", url);
  }
}

// Load a game/position that was shared via the URL hash.
async function loadFromHash() {
  const h = location.hash || "";
  try {
    if (h.startsWith("#g=")) {
      const url = tokenToUrl(decodeURIComponent(h.slice(3)));
      if (!url) return false;
      await openGameFromLink(url);
      return true;
    }
    if (h.startsWith("#z=")) {
      const pgn = await gunzip(h.slice(3));
      el.pgnInput.value = pgn;
      loadGame(parseGame(pgn));
      return true;
    }
    if (h.startsWith("#pgn=")) {
      const pgn = decodeURIComponent(escape(atob(h.slice(5))));
      el.pgnInput.value = pgn;
      loadGame(parseGame(pgn));
      return true;
    }
    if (h.startsWith("#fen=")) {
      const fen = decodeURIComponent(h.slice(5));
      new Chess(fen); // validates
      loadGame({ headers: { White: "Position", Black: "analysis" }, moves: [], startFen: fen });
      return true;
    }
  } catch (e) { /* fall through to empty board */ }
  return false;
}

// ---------- import card folding ----------
// With a game open the import form is just dead weight at the top of the page,
// pushing the board below the fold. Fold it to one line until it's wanted.
function setImportOpen(open) {
  el.impBody.classList.toggle("hidden", !open);
  el.impBar.classList.toggle("hidden", open);
}
function renderImportBar() {
  const h = state.headers;
  if (!state.moves.length) { setImportOpen(true); return; }
  const count = new Set(state.moves.map(m => m.moveNo)).size;
  el.impBarTxt.textContent = (h.Event && h.Event !== "?" ? h.Event : "Game loaded") +
    " · " + count + (count === 1 ? " move" : " moves");
  setImportOpen(false);
}

// ---------- share bar ----------
let shareTimer = null;
function flashShare(msg) {
  if (!el.shareNote) return;
  el.shareNote.textContent = msg;
  el.shareNote.classList.remove("hidden");
  clearTimeout(shareTimer);
  shareTimer = setTimeout(() => el.shareNote.classList.add("hidden"), 2200);
}

// ---------- import from a Chess.com / Lichess account ----------
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function fmtDate(d) {
  if (!(d instanceof Date) || isNaN(d)) return "";
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined,
    sameYear ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" });
}
function setAcctMsg(text, isErr) {
  el.acctMsg.textContent = text || "";
  el.acctMsg.classList.toggle("err", !!isErr);
  el.acctMsg.classList.toggle("hidden", !text);
}

// The one import field takes either a username or a link to a single game.
// Anything that looks like a link is handled as one — including links we don't
// recognise, which then say so instead of being looked up as a username.
const looksLikeUrl = (s) => /^https?:\/\//i.test(s);

function loadFromInput() {
  const txt = el.userInput.value.trim();
  if (!txt || state.acct.loading) return;
  if (looksLikeUrl(txt)) openGameFromLink(txt);
  else loadAccountGames();
}

// Open the one game a Chess.com / Lichess link points at.
async function openGameFromLink(link) {
  state.acct.loading = true;
  el.loadUser.disabled = true;
  setAcctMsg("Fetching that game…", false);
  try {
    // A Chess.com link without ?username= (an /analysis/ one, say) can still be
    // found if we know whose game to look through — use the last account searched.
    const g = await fetchGameByUrl(link, {
      onProgress: (m) => setAcctMsg(m, false),
      fallbackUser: state.acct.user,
    });
    let parsed;
    try { parsed = parseGame(g.pgn); }
    catch (e) { throw new Error("Could not read that game's PGN."); }

    el.pgnInput.value = g.pgn;
    // Face the board towards whoever the link is about: the ?username= on a
    // Chess.com link, the /black suffix on a Lichess one, or the last account
    // searched if it happens to be one of the two players.
    const players = { white: parsed.headers.White || "", black: parsed.headers.Black || "" };
    const side = playerSide(players, g.user || state.acct.user);
    state.flip = side ? side === "b" : g.color === "black";

    loadGame(parsed);   // also clears the game-list highlight and the source
    state.source = g.ref || null;
    setAcctMsg((players.white || "White") + " vs " + (players.black || "Black") + " — loaded.", false);
    document.querySelector(".boardcard").scrollIntoView({ block: "nearest", behavior: "smooth" });
  } catch (e) {
    setAcctMsg(e.message || "Could not open that game.", true);
  } finally {
    state.acct.loading = false;
    el.loadUser.disabled = false;
  }
}

async function loadAccountGames() {
  const site = el.siteSel.value;
  const user = el.userInput.value.trim();
  if (!user || state.acct.loading) return;
  state.acct.loading = true;
  el.loadUser.disabled = true;
  el.gameList.classList.add("hidden");
  setAcctMsg("Fetching games…", false);
  try {
    const games = await fetchGames(site, user, { max: 30 });
    state.acct = { site, user, games, activeId: null, loading: false };
    try {
      localStorage.setItem("ca_site", site);
      localStorage.setItem("ca_user", user);
    } catch (e) { /* private mode */ }
    setAcctMsg(games.length + " recent games — click one to open it.", false);
    renderGameList();
  } catch (e) {
    state.acct.games = [];
    setAcctMsg(e.message || "Could not load those games.", true);
  } finally {
    state.acct.loading = false;
    el.loadUser.disabled = false;
  }
}

const OUTCOME_GLYPH = { win: "W", loss: "L", draw: "½" };

function renderGameList() {
  const { games, user } = state.acct;
  el.gameList.innerHTML = "";
  el.gameList.classList.toggle("hidden", !games.length);
  for (const g of games) {
    const side = playerSide(g, user);
    const out = outcomeFor(g, user);
    const name = (who, elo, isMe) =>
      '<span class="' + (isMe ? "me" : "") + '">' + esc(who) + "</span>" +
      (elo ? ' <span class="el">' + elo + "</span>" : "");

    const row = document.createElement("div");
    row.className = "grow" + (g.id === state.acct.activeId ? " on" : "");
    row.innerHTML =
      '<span class="gres ' + out + '">' + OUTCOME_GLYPH[out] + "</span>" +
      '<div class="gmain">' +
        '<div class="gp">' + name(g.white, g.whiteElo, side === "w") +
          ' <span class="vs">vs</span> ' + name(g.black, g.blackElo, side === "b") + "</div>" +
        (g.opening ? '<div class="gop">' + esc(g.opening) + "</div>" : "") +
      "</div>" +
      '<div class="gmeta"><span class="tc">' + esc(g.timeClass || "") + "</span><br>" +
        esc(fmtDate(g.date)) + "</div>";
    row.addEventListener("click", () => openAccountGame(g));
    el.gameList.appendChild(row);
  }
}

function openAccountGame(g) {
  let parsed;
  try { parsed = parseGame(g.pgn); }
  catch (e) { setAcctMsg("Could not read that game's PGN.", true); return; }
  el.pgnInput.value = g.pgn;
  // Show the board from the perspective of the player whose games these are.
  state.flip = playerSide(g, state.acct.user) === "b";
  loadGame(parsed);                 // clears activeId and source
  state.acct.activeId = g.id;
  state.source = g.ref || null;
  renderGameList();
  document.querySelector(".boardcard").scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// ---------- captured material ----------
const PIECE_GLYPH = { p: "♟", n: "♞", b: "♝", r: "♜", q: "♛" };
const INIT = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const PVAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };

function countPieces(fen) {
  const w = { p: 0, n: 0, b: 0, r: 0, q: 0 }, b = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  for (const ch of fen.split(" ")[0]) {
    const lc = ch.toLowerCase();
    if (w[lc] !== undefined) (ch === ch.toUpperCase() ? w : b)[lc]++;
  }
  return { w, b };
}
function capHtml(list, colorClass) {
  return list.map((t) => '<span class="cap ' + colorClass + '">' + PIECE_GLYPH[t] + "</span>").join("");
}
function renderMaterial(fen) {
  const { w, b } = countPieces(fen);
  const capByWhite = [], capByBlack = [];
  let diff = 0;
  for (const t of ["p", "n", "b", "r", "q"]) {
    for (let i = 0; i < INIT[t] - b[t]; i++) capByWhite.push(t); // black pieces White took
    for (let i = 0; i < INIT[t] - w[t]; i++) capByBlack.push(t); // white pieces Black took
    diff += PVAL[t] * (w[t] - b[t]);
  }
  el.capW.innerHTML = capHtml(capByWhite, "b") + (diff > 0 ? '<span class="adv">+' + diff + "</span>" : "");
  el.capB.innerHTML = capHtml(capByBlack, "w") + (diff < 0 ? '<span class="adv">+' + -diff + "</span>" : "");
}

const PIECE_LONG = { p: "a pawn", n: "a knight", b: "a bishop", r: "a rook", q: "your queen" };

// Plain-English, coach-style note for a classified move.
function coachNote(mv) {
  const b = mv.bestSan;
  const cap = mv.san.includes("x");
  const check = /[+#]/.test(mv.san);
  // If we can name WHY the move went wrong, lead with that — the ★ best move is
  // shown separately below. Falls back to the generic line when no motif fired.
  if (mv.motif && mv.motif.text) return mv.motif.text;
  switch (mv.cls) {
    // The rare good moves get the same specificity the bad ones do: name what was
    // offered, and how forced the find was. The "why" walk-through sits below.
    case "brilliant": return "A brilliant sacrifice — you offer " + (PIECE_LONG[mv.sacPiece] || "material") +
      ", and taking it doesn't save your opponent: the follow-up keeps you on top.";
    case "great": return "A great find — practically the only move that works here" +
      (mv.onlyGap ? ": anything else gives up " + mv.onlyGap + "% of your winning chances." : ".");
    case "best": return check ? "The sharpest move — you keep the pressure on."
      : cap ? "The best move — you grab the key material." : "The strongest move in the position.";
    case "good": return "A sound, solid move — nothing lost.";
    case "book": return "A well-known opening move.";
    case "inaccuracy": return "Slightly inaccurate" + (b ? " — " + b + " was a touch stronger." : ".");
    case "mistake": return "A mistake — this hands your opponent chances" + (b ? ". " + b + " was better." : ".");
    case "blunder": return "A blunder — this drops material or the game" + (b ? ". " + b + " was much stronger." : ".");
    default: return "";
  }
}

function renderAssessment() {
  const show = state.reviewed && state.ply > 0 && !state.explore;
  if (!show) { el.assessBox.classList.add("hidden"); return; }
  const mv = state.moves[state.ply - 1];
  const detail = moveLesson(mv);
  $("moveLesson").classList.toggle("hidden", !detail);
  el.assessNote.textContent = detail && !mv.motif ? "" : coachNote(mv);
  if (detail) {
    $("consequence").textContent = detail.consequence;
    $("showReply").textContent = "See the reply · " + detail.reply;
    $("showReply").onclick = () => enterWalkthrough(mv.fenAfter, mv.afterLine,
      fmtEval(mv.cpWhite, mv.mateWhite), "After " + mv.san);
    $("alternative").textContent = detail.alternative ? "Instead, " + mv.bestSan + " — " + detail.alternative : "";
    $("takeaway").textContent = detail.lesson;
  }
  // Show the engine's move whenever it is GENUINELY better than what was played —
  // so good/excellent moves still say "★ Qf4 was best", but a move that already
  // matches (or beats) the engine's own line shows nothing. Comparing mover-POV
  // evals is what avoids the old paradox of labelling a WORSE move "best": the
  // played-move eval and the pre-move best-line eval come from different searches
  // and can cross near equality.
  const played = moverEval(mv.cpWhite, mv.mateWhite, mv.color);
  const best = moverEval(mv.bestCpWhite, mv.bestMateWhite, mv.color);
  if (mv.bestSan && mv.bestSan !== mv.san && best > played + 5) {
    el.assessBest.classList.remove("hidden");
    el.assessBest.classList.add("clickable");
    el.assessBest.innerHTML =
      '<span class="cg" style="color:var(--best)">★</span> <b>' + mv.bestSan + "</b> was best" +
      (mv.bestLine && mv.bestLine.length ? '<span class="preview-hint">💡 Explain</span>' : "") +
      '<span class="evchip">' + fmtEval(mv.bestCpWhite, mv.bestMateWhite) + "</span>";
    el.assessBest.onclick = () => (mv.bestLine && mv.bestLine.length ? enterExplain(mv) : previewBest(mv));
  } else if ((mv.cls === "brilliant" || mv.cls === "great") && mv.afterLine && mv.afterLine.length) {
    // A brilliancy earns the same walk-through a blunder gets — but forwards: step
    // through the engine's line FROM AFTER the move and watch the sacrifice hold.
    el.assessBest.classList.remove("hidden");
    el.assessBest.classList.add("clickable");
    el.assessBest.innerHTML =
      '<span class="cg" style="color:var(' + CLASSES[mv.cls].v + ')">' + CLASSES[mv.cls].g + "</span> " +
      "<b>See why it works</b>" +
      '<span class="preview-hint">💡 Explain</span>' +
      '<span class="evchip">' + fmtEval(mv.cpWhite, mv.mateWhite) + "</span>";
    el.assessBest.onclick = () => enterFollowUp(mv);
  } else { el.assessBest.classList.add("hidden"); el.assessBest.onclick = null; }
  el.assessBox.classList.remove("hidden");
}

// Play the engine's recommended move on the board (branch from the position
// before the played move) so the user can see where it goes and continue it.
function previewBest(mv) {
  if (!mv || !mv.bestFrom) return;
  playToken++;
  const chess = new Chess(mv.fenBefore);
  try { chess.move({ from: mv.bestFrom, to: mv.bestTo, promotion: mv.bestPromo || undefined }); }
  catch (e) { return; }
  state.explore = { base: mv.fenBefore, chess, arrow: { from: mv.bestFrom, to: mv.bestTo } };
  state.selected = null;
  el.exploreBar.classList.remove("hidden");
  renderExploreLine();
  drawBoard();
  animateMove(mv.bestFrom, mv.bestTo);
  playMoveSound({ san: mv.bestSan || "" });
  renderReadout(); renderAssessment(); restartLive();
}

// ---------- "Explain": walk an engine line one move at a time ----------
// For a move that wasn't best, step through the line the engine recommends INSTEAD
// (from before the move). For a brilliant/great move, step through the line that
// follows it, to see why it holds. Each ‹ › plays / takes back one move on the
// board. "Got it" returns to the review.
function enterWalkthrough(baseFen, uciLine, evalStr, title) {
  if (!uciLine || !uciLine.length) return;
  playToken++;
  const chess = new Chess(baseFen);
  const line = [], sans = [];
  for (const uci of uciLine) {
    let m;
    try { m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.slice(4, 5) || undefined }); }
    catch (e) { break; }
    if (!m) break;
    line.push(uci); sans.push(m.san);
    if (line.length >= 12) break;                 // enough to make the point, still digestible
  }
  if (!line.length) return;
  state.explain = { ply: state.ply, base: baseFen, line, sans, idx: 1, eval: evalStr, title };
  state.selected = null;
  el.exploreBar.classList.add("hidden");
  renderExplain(true);
}
function enterExplain(mv) {
  if (!mv) return;
  enterWalkthrough(mv.fenBefore, mv.bestLine, fmtEval(mv.bestCpWhite, mv.bestMateWhite), "The best line");
}
function enterFollowUp(mv) {
  if (!mv) return;
  enterWalkthrough(mv.fenAfter, mv.afterLine, fmtEval(mv.cpWhite, mv.mateWhite), "Why " + mv.san + " works");
}

function renderExplain(animate) {
  const ex = state.explain;
  if (!ex) return;
  const chess = new Chess(ex.base);
  let from = null, to = null;
  for (let i = 0; i < ex.idx; i++) {
    const u = ex.line[i];
    const step = chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u.slice(4, 5) || undefined });
    if (i === ex.idx - 1) ex.description = describeStep(chess, step);
    from = u.slice(0, 2); to = u.slice(2, 4);
  }
  state.explore = { base: ex.base, chess, arrow: { from, to } };   // reuse the exploration board
  el.explainBar.classList.remove("hidden");
  const parts = ex.sans.map((s, i) => (i === ex.idx - 1 ? "<b>" + esc(s) + "</b>" : esc(s)));
  el.explainTxt.innerHTML = '<span class="bulb">💡</span> ' + parts.join(" ") +
    ' <span class="evchip">' + ex.eval + "</span>";
  const activeStep = el.explainTxt.querySelector("b");
  el.explainTxt.scrollLeft = activeStep.offsetLeft - el.explainTxt.offsetLeft - el.explainTxt.clientWidth / 2;
  el.explainPrev.disabled = ex.idx <= 1;
  el.explainNext.disabled = ex.idx >= ex.line.length;
  drawBoard();
  if (animate && from) animateMove(from, to);
  renderReadout(); renderAssessment(); restartLive();
}

function explainStep(delta) {
  const ex = state.explain;
  if (!ex) return;
  const ni = Math.max(1, Math.min(ex.line.length, ex.idx + delta));
  if (ni === ex.idx) return;
  playToken++;
  const forward = ni > ex.idx;
  ex.idx = ni;
  renderExplain(forward);
  playMoveSound({ san: ex.sans[ex.idx - 1] });
}

function exitExplain() {
  const ply = state.explain ? state.explain.ply : state.ply;
  state.explain = null;
  state.explore = null;
  el.explainBar.classList.add("hidden");
  el.exploreBar.classList.add("hidden");
  goto(ply);
}

// Play the NEXT single move of an engine line (one click = one move). The engine
// then re-analyzes the new position, so clicking a line again continues it.
function playLine(fen, pv) {
  selectView("board");
  el.explorerCard.hidePopover();
  if (!pv || !pv.length) return;
  playToken++;
  // Continue the current line if this click starts from the current explore
  // position; otherwise begin a fresh line from `fen`.
  let base, chess;
  if (state.explore && state.explore.chess.fen() === fen) {
    base = state.explore.base;
    chess = state.explore.chess;
  } else {
    base = fen;
    chess = new Chess(fen);
  }
  const u = pv[0];
  let mv;
  try { mv = chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u.slice(4, 5) || undefined }); }
  catch (e) { return; }
  if (!mv) return;
  state.explore = { base, chess, arrow: { from: mv.from, to: mv.to } };
  state.selected = null;
  el.exploreBar.classList.remove("hidden");
  renderExploreLine();
  drawBoard();
  animateMove(mv.from, mv.to);
  playMoveSound(mv);
  renderReadout(); renderAssessment(); restartLive();
}

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
}

// Win-probability line across the whole game with dots on notable moves.
function drawEvalGraph() {
  const ready = state.reviewed && state.moves.length > 0;
  el.graphCard.classList.toggle("hidden", !state.moves.length);
  el.graphCard.classList.toggle("pending", !ready);
  if (!ready) return;
  const cv = el.evalGraph;
  const W = Math.max(300, cv.getBoundingClientRect().width), H = cv.clientHeight || 100;
  const dpr = window.devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr;
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const N = state.moves.length;
  const first = state.moves[0];
  const pts = [wpFromNode(first.bestCpWhite, first.bestMateWhite)];
  for (const m of state.moves) pts.push(m.mateWhite != null ? (m.mateWhite > 0 ? 100 : 0) : winPct(m.cpWhite));
  const X = (i) => (i / N) * W;
  const Y = (v) => H - (v / 100) * H;

  ctx.fillStyle = cssVar("--panel2"); ctx.fillRect(0, 0, W, H);          // black-advantage ground
  ctx.beginPath(); ctx.moveTo(0, H);
  pts.forEach((v, i) => ctx.lineTo(X(i), Y(v)));
  ctx.lineTo(W, H); ctx.closePath();
  ctx.fillStyle = "#e9e7df"; ctx.fill();                                  // white-advantage area

  ctx.strokeStyle = "rgba(128,128,128,.45)"; ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(0, Y(50)); ctx.lineTo(W, Y(50)); ctx.stroke(); ctx.setLineDash([]);

  ctx.strokeStyle = "rgba(60,66,74,.55)"; ctx.lineWidth = 1;
  ctx.beginPath(); pts.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v)))); ctx.stroke();

  const notable = { brilliant: 1, great: 1, inaccuracy: 1, mistake: 1, blunder: 1 };
  state.moves.forEach((m, i) => {
    if (!notable[m.cls]) return;
    ctx.beginPath(); ctx.arc(X(i + 1), Y(pts[i + 1]), 3.4, 0, 7);
    ctx.fillStyle = cssVar(CLASSES[m.cls].v); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.2; ctx.stroke();
  });

  for (const { ply } of moments) {
    ctx.beginPath();
    ctx.arc(X(ply), Y(pts[ply]), 6, 0, Math.PI * 2);
    ctx.strokeStyle = cssVar("--accent-ink");
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  const cx = X(state.ply);
  ctx.strokeStyle = cssVar("--accent"); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, H); ctx.stroke();
}

// Seconds spent on each move, one bar per move, coloured by how good the move
// was — so a blunder played in two seconds is impossible to miss.
function showTimeReading(ply) {
  const move = state.moves[ply - 1];
  $("timeReading").textContent = move
    ? move.moveNo + (move.color === "w" ? ". " : "... ") + move.san + " · " +
      (move.spent == null ? "No time recorded" : move.spent.toFixed(1) + "s")
    : "";
}

function drawTimeGraph() {
  const show = state.hasClocks && state.moves.length;
  el.timeChartCard.classList.toggle("hidden", !show || !state.moves.some(m => m.spent != null));
  if (!show) return;

  showTimeReading(state.ply);
  const cv = el.timeGraph;
  const W = Math.max(300, cv.getBoundingClientRect().width), H = cv.clientHeight || 64;
  const dpr = window.devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr;
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const N = state.moves.length;
  const spents = state.moves.map((m) => (m.spent == null ? 0 : m.spent));
  // One long think shouldn't flatten everything else, so scale to the 95th
  // percentile and let the rare outlier clip at full height.
  const sorted = spents.filter((_,i) => state.moves[i].spent != null).sort((a, b) => a - b);
  const cap = Math.max(1, sorted[Math.floor(sorted.length * 0.95)] || 1);
  const pad = 2;
  const bw = Math.max(1, (W - pad * 2) / N - 1);

  ctx.fillStyle = cssVar("--panel2");
  ctx.fillRect(0, 0, W, H);

  state.moves.forEach((m, i) => {
    const x = pad + (i / N) * (W - pad * 2);
    if (m.spent == null) return;
    const h = Math.max(2, Math.min(1, spents[i] / cap) * (H - 8));
    ctx.fillStyle = state.reviewed ? cssVar(CLASSES[m.cls].v) : cssVar("--muted");
    ctx.globalAlpha = m.color === "w" ? 1 : 0.55;   // Black's moves sit dimmer
    ctx.fillRect(x, H - h, bw, h);
  });
  ctx.globalAlpha = 1;

  if (!state.ply) return;
  const cx = pad + (Math.max(0, state.ply - 1) / N) * (W - pad * 2) + bw / 2;
  ctx.strokeStyle = cssVar("--accent"); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, H); ctx.stroke();
}

// The line that turns clock data into an actual diagnosis: did the moves that
// went wrong get less thought than the rest? Errors = inaccuracy or worse; book
// moves are excluded from the comparison since theory is played instantly.
const WENT_WRONG = { inaccuracy: 1, mistake: 1, blunder: 1 };
function timeVerdict(color) {
  const mine = state.moves.filter((m) => m.color === color && m.spent != null && m.cls !== "book");
  const bad = mine.filter((m) => WENT_WRONG[m.cls]).map((m) => m.spent);
  const good = mine.filter((m) => !WENT_WRONG[m.cls]).map((m) => m.spent);
  if (bad.length < 3 || good.length < 5) return null;   // too small a sample to claim anything
  return { bad: median(bad), good: median(good), n: bad.length };
}
function renderTimeNote() {
  if (!state.reviewed || !state.hasClocks) { el.timeNote.classList.add("hidden"); return; }
  const rows = [];
  for (const c of ["w", "b"]) {
    const v = timeVerdict(c);
    if (!v) continue;
    const who = (c === "w" ? state.headers.White : state.headers.Black) || (c === "w" ? "White" : "Black");
    const ratio = v.good > 0 ? v.bad / v.good : 1;
    const verdict = ratio <= 0.6 ? " — the errors were the rushed moves."
      : ratio >= 1.6 ? " — so the errors came from the long thinks, not from rushing."
      : " — thinking time wasn’t what separated them.";
    rows.push("<b>" + esc(who) + "</b> spent a median <b>" + fmtSecs(v.bad) + "</b> on the " +
      v.n + " moves that went wrong, versus <b>" + fmtSecs(v.good) + "</b> on the rest" + verdict);
  }
  el.timeNote.innerHTML = rows.join("<br>");
  el.timeNote.classList.toggle("hidden", !rows.length);
}

// A one-line-per-side pattern across the game's mistakes, e.g. "3 of 4 costly
// moves left a piece undefended." Silent unless one motif dominates a side.
function renderMotifNote() {
  if (!state.reviewed) { el.motifNote.classList.add("hidden"); return; }
  const rows = [];
  for (const c of ["w", "b"]) {
    const line = rollup(state.moves, c);
    if (!line) continue;
    const who = (c === "w" ? state.headers.White : state.headers.Black) || (c === "w" ? "White" : "Black");
    rows.push("<b>" + esc(who) + "</b> — " + line);
  }
  el.motifNote.innerHTML = rows.join("<br>");
  el.motifNote.classList.toggle("hidden", !rows.length);
}

// ---------- clocks ----------
function fmtSecs(s) {
  if (s == null) return "";
  if (s < 10) return s.toFixed(1) + "s";
  s = Math.round(s);
  if (s < 60) return s + "s";
  const m = Math.floor(s / 60);
  return m + "m " + String(Math.round(s % 60)).padStart(2, "0") + "s";
}
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};

// ---------- parsing ----------
function parseGame(pgn) {
  const headers = {};
  for (const m of pgn.matchAll(/\[(\w+)\s+"([^"]*)"\]/g)) headers[m[1]] = m[2];
  const c = new Chess();
  try { c.loadPgn(pgn); }
  catch (e) { c.loadPgn(pgn.replace(/\{[^}]*\}/g, "").replace(/\$\d+/g, "")); }
  const startFen = headers.FEN ? headers.FEN : DEFAULT_FEN;
  const rc = new Chess(startFen);
  const verbose = c.history({ verbose: true });
  const moves = verbose.map((h, idx) => {
    const fenBefore = rc.fen();
    const m = rc.move(h.san);
    return {
      san: m.san, from: m.from, to: m.to,
      uci: m.from + m.to + (m.promotion || ""),
      color: m.color, fenBefore, fenAfter: rc.fen(),
      moveNo: rc.moveNumber() - (m.color === "w" ? 0 : 1),
      clock: null, spent: null,
    };
  });
  attachClocks(moves, c.getComments(), headers);
  return { headers, startFen, moves };
}

const updateRetry = setupRetry();

function loadGame(parsed) {
  if (state.reviewing) {
    state.cancel.cancelled = true;
    el.progress.classList.add("hidden");
    el.reviewBtn.classList.remove("cancel");
  }
  el.exploreBar.classList.add("hidden");
  el.reviewError.classList.add("hidden");
  state.headers = parsed.headers;
  state.moves = parsed.moves;
  state.startFen = parsed.startFen;
  state.ply = 0;
  selectView("board");
  state.reviewed = false;
  state.review = null;
  state.explore = null;
  state.selected = null;
  state.opening = detectOpening(parsed.moves);
  state.hasClocks = parsed.moves.some(m => m.clock != null);
  el.timeNote.classList.add("hidden");
  // A pasted game has no site to point at; the importers set this again after.
  state.source = null;
  // Any other import path (paste / FEN / sample / share link) deselects the
  // account game list; openAccountGame re-selects the row it just opened.
  state.acct.activeId = null;
  renderGameList();
  renderImportBar();
  renderHeader();
  renderOpening();
  renderMoveList();
  updateRetry([]);
  clearMoments();
  el.reviewBtn.textContent = "Analyze game";
  el.summary.classList.add("hidden");
  el.accStrip.classList.add("hidden");
  el.phases.classList.add("hidden");
  el.reviewBtn.disabled = !state.moves.length || !state.booted;
  goto(0);
}

// ---------- rendering ----------
function renderHeader() {
  const h = state.headers;
  const hasGame = !!(h.White || h.Black || state.moves.length);
  el.hdrTitle.textContent = hasGame ? (h.White || "White") + "  vs  " + (h.Black || "Black")
                                    : "Analysis board";
  el.pWName.textContent = h.White || "White";
  el.pBName.textContent = h.Black || "Black";
  el.pWElo.textContent = h.WhiteElo ? "(" + h.WhiteElo + ")" : "";
  el.pBElo.textContent = h.BlackElo ? "(" + h.BlackElo + ")" : "";
  const bits = [];
  if (h.Date) bits.push(h.Date.replace(/\./g, "-"));
  if (h.ECO) bits.push("ECO " + h.ECO);
  if (h.Result) bits.push(h.Result);
  if (h.Termination) bits.push(h.Termination);
  el.hdrMeta.textContent = hasGame && bits.length ? bits.join("  ·  ")
    : "";
}

function renderOpening() {
  const op = state.opening; // [eco, name]
  if (!op) { el.openingName.classList.add("hidden"); return; }
  el.openingName.textContent = op[1] + "  ·  " + op[0];
  el.openingName.classList.remove("hidden");
}

let moments = [];

function scrollToMove(move) {
  if (!move || el.movelist.classList.contains("hidden")) return;
  const list = el.movelist.getBoundingClientRect(), row = move.getBoundingClientRect();
  if (row.top < list.top) el.movelist.scrollTop += row.top - list.top;
  else if (row.bottom > list.bottom) el.movelist.scrollTop += row.bottom - list.bottom;
}

function showMoveView(critical) {
  $("showMoments").disabled = !state.reviewed;
  $("showMoments").title = state.reviewed ? "" : "Analyze the game to see critical moments";
  $("showMoves").setAttribute("aria-pressed", String(!critical));
  $("showMoments").setAttribute("aria-pressed", String(critical));
  el.movelist.classList.toggle("hidden", critical);
  $("moments").classList.toggle("hidden", !critical);
  if (!critical) scrollToMove(el.movelist.querySelector(".active"));
}

function clearMoments() {
  moments = [];
  showMoveView(false);
  $("momentList").replaceChildren();
}

function renderMoments(side) {
  moments = criticalMoments(state.moves, side);
  for (const button of document.querySelectorAll(".momentFilters button")) {
    button.setAttribute("aria-pressed", String(button.dataset.side === side));
  }
  $("momentHint").textContent = moments.length
    ? "Ranked by win chance lost in percentage points (pp). Evaluations favor White when positive."
    : "No missed moves cost 5 or more percentage points for this selection.";
  const list = $("momentList");
  list.replaceChildren();
  for (const { move: m, ply } of moments) {
    const row = document.createElement("button");
    row.className = "moment";
    row.dataset.ply = ply;
    row.style.setProperty("--moment-color", "var(" + CLASSES[m.cls].v + ")");
    const player = m.color === "w" ? "White" : "Black";
    const notation = m.moveNo + (m.color === "w" ? ". " : "... ") + m.san;
    const before = fmtEval(m.bestCpWhite, m.bestMateWhite);
    const after = fmtEval(m.cpWhite, m.mateWhite);
    row.innerHTML = '<strong>' + esc(notation) + ' · ' + player + '</strong>' +
      '<span class="momentLoss">−' + m.loss + ' pp</span>' +
      '<span>' + momentLabel(m) + '</span><span>' + before + ' → ' + after + '</span>' +
      '<b>Better · ' + esc(m.bestSan) + '</b><span class="momentAction">Review →</span>';
    row.title = player + " lost " + m.loss + " percentage points of estimated winning chances. View the lesson.";
    row.onclick = () => openReviewedMove(ply);
    list.appendChild(row);
  }
  markMoment();
}

function markMoment() {
  for (const row of $("momentList").children) {
    row.setAttribute("aria-current", +row.dataset.ply === state.ply ? "step" : "false");
  }
}

function openReviewedMove(ply) {
  state.explore = null;
  el.exploreBar.classList.add("hidden");
  goto(ply);
  revealLesson();
}

const isErrorMove = m => m.cls === "mistake" || m.cls === "blunder";

function jumpError() {
  const moves = state.moves;
  const next = moves.findIndex((m, i) => i >= state.ply && isErrorMove(m));
  const index = next < 0 ? moves.findIndex(isErrorMove) : next;
  if (index < 0 || !state.reviewed) return;
  openReviewedMove(index + 1);
}

function revealLesson() {
  selectView("board");
  const board = document.querySelector(".boardrow");
  const bounds = board.getBoundingClientRect();
  if (bounds.top < 0 || bounds.bottom > innerHeight) {
    document.querySelector(".boardcard").scrollIntoView({ block: "start" });
  }
}

// Compute the available height from the loaded-game header, independent of
// scroll position and of which move, lesson or engine line is selected.
const workspace = document.querySelector(".grid");
const gameHeading = document.querySelector(".ghead");
function fitBoard() {
  if (!workspace.classList.contains("analysis") || el.impBar.classList.contains("hidden")) return;
  const top = Math.ceil(workspace.getBoundingClientRect().top + window.scrollY);
  workspace.style.setProperty("--workspace-top", top + "px");
}
const headerObserver = new ResizeObserver(fitBoard);
headerObserver.observe(document.querySelector(".topbar"));
headerObserver.observe(document.querySelector(".import"));
window.addEventListener("resize", fitBoard);

function updateLayout() {
  const analyzing = state.moves.length > 0;
  workspace.classList.toggle("analysis", analyzing);
  if (analyzing) {
    el.impBarTxt.after(gameHeading);
    fitBoard();
  } else {
    document.querySelector(".boardcard").prepend(gameHeading);
  }
  // Exploration status shares the coach slot, leaving navigation accessible.
  const host = document.querySelector(analyzing ? ".coach" : ".boardcard");
  if (el.exploreBar.parentElement !== host) {
    if (analyzing) host.prepend(el.exploreBar);
    else host.append(el.exploreBar);
  }
}

function renderMoveList() {
  updateLayout();
  renderTimeDashboard(state, openReviewedMove);
  showStats();
  const M = state.moves;
  const nextError = $("jumpError");
  nextError.classList.toggle("hidden", !M.length);
  nextError.disabled = !state.reviewed || !M.some(isErrorMove);
  nextError.title = !state.reviewed ? "Analyze the game first" :
    nextError.disabled ? "No mistakes or blunders found" : "Go to the next mistake or blunder";
  el.movelist.innerHTML = "";
  if (!M.length) {
    el.movelist.innerHTML = '<div class="mvempty-msg">Load a game to see the moves here.</div>';
    return;
  }
  const offset = M[0].color === "b" ? 1 : 0;
  const rows = Math.ceil((M.length + offset) / 2);
  for (let r = 0; r < rows; r++) {
    const row = document.createElement("div");
    row.className = "mvrow";
    const no = document.createElement("div");
    no.className = "no"; no.textContent = M[0].moveNo + r + ".";
    row.appendChild(no);
    for (const idx of [2 * r - offset, 2 * r + 1 - offset]) {
      const cell = document.createElement(M[idx] ? "button" : "div");
      if (M[idx]) {
        const mv = M[idx];
        cell.className = "mv"; cell.dataset.ply = idx + 1;
        let inner = '<span class="san">' + mv.san + "</span>";
        if (state.reviewed) {
          const cl = CLASSES[mv.cls];
          cell.title = cl.label + " — " + classNotes[mv.cls];
          const fat = mv.cls === "brilliant" || mv.cls === "great" ? " fat" : "";
          inner += '<span class="cg' + fat + '" style="color:var(' + cl.v + ')">' + cl.g + "</span>";
          inner += '<span class="ev">' + fmtEval(mv.cpWhite, mv.mateWhite) + "</span>";
        }
        cell.innerHTML = inner;
        cell.addEventListener("click", () => openReviewedMove(idx + 1));
      } else cell.className = "mv empty";
      row.appendChild(cell);
    }
    el.movelist.appendChild(row);
  }
}

// There used to be an "estimated rating" here, mapped from accuracy by
// 6.8 * exp(0.0575 * acc). Checked against 64 real games spanning 280-3414 Elo,
// it was wrong by 1072 Elo on average: two players 2500 points apart produced
// the SAME accuracy (88.4% -> real 322, 89.3% -> real 2826), and the curve
// mathematically topped out near 2100, so every strong player was under-rated by
// ~1700. Nor is it a matter of re-fitting: accuracy does correlate with strength
// (r = 0.63), but even the best possible fit still misses by ~850 Elo, because a
// quiet game inflates accuracy and a sharp one deflates it whoever is playing.
// A number that wrong is worse than no number, so the estimate is gone.

const PHASE_LABEL = { opening: "Opening", middlegame: "Middlegame", endgame: "Endgame" };

// Accuracy by phase. One accuracy number says how well you played; three say WHERE you
// played badly, which is the only one of them you can act on.
function renderPhases() {
  const P = state.review.phases;
  if (!P) { el.phaseRows.replaceChildren(); return; }
  const rows = [];
  for (const ph of ["opening", "middlegame", "endgame"]) {
    const w = P[ph].w, b = P[ph].b;
    if (!w && !b) continue;                       // neither side had a move to judge here
    const cell = (x) => (x
      ? '<span class="pn">' + x.acc + '%</span><span class="pc">' + x.n + "</span>"
      : '<span class="pn dim">–</span><span class="pc"></span>');
    rows.push('<div class="phaserow"><span class="pl">' + PHASE_LABEL[ph] + "</span>" +
      '<span class="pv">' + cell(w) + "</span>" +
      '<span class="pv">' + cell(b) + "</span></div>");
  }
  el.phaseRows.innerHTML = rows.join("");
}

function showStats(view = state.reviewed ? "summary" : "timeCard") {
  $("gameStats").classList.toggle("hidden", !state.moves.length);
  $("statsPending").classList.toggle("hidden", state.reviewed || state.hasClocks);
  const unavailable = {
    summary: !state.reviewed && "Analyze the game to see move quality",
    timeCard: !state.hasClocks && "This game has no clock readings",
    phases: !state.reviewed ? "Analyze the game to see phase accuracy" :
      !el.phaseRows.childElementCount && "No moves outside opening theory",
  };
  for (const button of document.querySelectorAll("#gameStats .statsSwitch button")) {
    const id = button.getAttribute("aria-controls");
    const active = id === view && !unavailable[id];
    button.disabled = Boolean(unavailable[id]);
    button.title = unavailable[id] || "";
    button.setAttribute("aria-pressed", String(active));
    el[id].classList.toggle("hidden", !active);
  }
}

function renderSummary() {
  const R = state.review;
  // Headline accuracies stay up beside the board; the breakdown lives below.
  function accuracy(side, name, score) {
    return '<div class="a' + (side === (state.flip ? "b" : "w") ? " focus" : "") + '"><span class="player">' + esc(state.headers[name] || name) +
      '</span><b>' + score + "%</b>" + "</div>";
  }
  el.accStrip.innerHTML = accuracy("w", "White", R.accWhite) + accuracy("b", "Black", R.accBlack);
  el.accStrip.classList.remove("hidden");
  renderPhases();
  renderTimeNote();
  renderMotifNote();
  el.counts.innerHTML = "";
  for (const k of CLASS_ORDER) {
    const w = R.counts.w[k] || 0, b = R.counts.b[k] || 0;
    const row = document.createElement("div");
    row.className = "countrow";
    row.title = classNotes[k];
    row.innerHTML =
      '<span class="g" style="background:var(' + CLASSES[k].v + ')">' + glyphSvg(k) + "</span>" +
      '<span class="cl">' + CLASSES[k].label + "</span>" +
      '<span class="cw">' + w + "</span><span class=\"cb\">" + b + "</span>";
    el.counts.appendChild(row);
  }
}

// A single comparable number from the mover's point of view, so "is the engine's
// move actually better than mine?" is one comparison. Mate scores dominate cp.
function moverEval(cpWhite, mateWhite, color) {
  const white = mateWhite != null ? (mateWhite > 0 ? 1e6 - mateWhite : -1e6 - mateWhite) : (cpWhite || 0);
  return color === "w" ? white : -white;
}
function fmtEvalBar(cp, mate) {
  if (mate != null) return "M" + Math.abs(mate);
  if (Math.abs(cp || 0) >= MATE_CP) return "#";
  return (Math.abs(cp || 0) / 100).toFixed(1);
}
function updateEvalBar(cp, mate) {
  const wp = wpFromNode(cp, mate);
  el.evalFill.style.transform = "scaleY(" + wp / 100 + ")";
  el.evalNum.textContent = fmtEvalBar(cp, mate);
  el.evalNum.className = "evalnum " + (wp >= 50 ? "bot" : "top");
}

function renderReadout() {
  el.readMove.closest(".coach").scrollTop = 0;
  const current = state.moves[state.ply - 1];
  const last = state.moves[state.moves.length - 1];
  $("plyCount").textContent = last ? (current?.moveNo || 0) + " / " + last.moveNo : "";

  if (state.explain) {
    el.readGlyph.style.background = "var(--best)";
    el.readGlyph.textContent = "★";
    el.readMove.textContent = state.explain.title || "The best line";
    el.readSub.textContent = state.explain.description;
    return;
  }
  if (state.explore) {
    el.readGlyph.style.background = "var(--accent)";
    el.readGlyph.textContent = "⌕";
    el.readMove.textContent = "Analysis line";
    el.readSub.innerHTML = "Exploring a variation. <b>Return to game</b> to resume review.";
    return;
  }
  const mv = state.ply > 0 ? state.moves[state.ply - 1] : null;
  if (!mv) {
    el.readGlyph.style.background = "var(--muted)";
    el.readGlyph.textContent = "○";
    el.readMove.textContent = "Starting position";
    el.readSub.innerHTML = "Use ← → keys or click a move. <b>Drag a piece</b> (or click it) to explore lines.";
    return;
  }
  if (state.reviewed) {
    const cl = CLASSES[mv.cls];
    el.readGlyph.style.background = "var(" + cl.v + ")";
    el.readGlyph.innerHTML = glyphSvg(mv.cls);   // drawn mark, centred by geometry
    el.readMove.textContent = mv.moveNo + (mv.color === "w" ? ". " : "... ") + mv.san + "  —  " + cl.label;
    let sub = "Eval " + fmtEval(mv.cpWhite, mv.mateWhite);
    if (mv.spent != null) sub += " · took " + fmtSecs(mv.spent);
    if (mv.loss >= 5) sub += " · lost " + mv.loss + "% win chance";
    el.readSub.innerHTML = sub;   // the "stronger move" suggestion lives in the assessment card
  } else {
    el.readGlyph.style.background = "var(--muted)";
    el.readGlyph.textContent = "•";
    el.readMove.textContent = mv.moveNo + (mv.color === "w" ? ". " : "... ") + mv.san;
    el.readSub.innerHTML = (mv.spent != null ? "Took " + fmtSecs(mv.spent) + " · r" : "R") +
      'un <b>Analyze game</b> for move classifications.';
  }
}

// ---------- move animation ----------
let playToken = 0; // cancels an in-flight line playback when the user does anything else
function dispCR(square) {
  const file = square.charCodeAt(0) - 97, rank = +square[1];
  return { c: state.flip ? 7 - file : file, r: state.flip ? rank - 1 : 8 - rank };
}
// Slide the piece now sitting on `to` from where it started (FLIP technique).
function animateMove(from, to) {
  const pc = el.board.querySelector('[data-sq="' + to + '"] .pc');
  if (!pc) return;
  const size = el.board.getBoundingClientRect().width / 8;
  const f = dispCR(from), t = dispCR(to);
  const dx = (f.c - t.c) * size, dy = (f.r - t.r) * size;
  pc.style.transition = "none";
  pc.style.transform = "translate(" + dx + "px," + dy + "px)";
  pc.getBoundingClientRect(); // force reflow so the next frame animates
  requestAnimationFrame(() => { pc.style.transition = "transform .2s ease"; pc.style.transform = "translate(0,0)"; });
}

// The Chess.com-style celebration for a rare move. Fired once, when you step
// FORWARD onto a brilliant or great move (like the move sound and animation).
// The element is appended to the destination square, which the next drawBoard
// rebuilds away — so navigating on naturally cancels an in-flight flourish and
// at most one can ever exist.
const FLOURISH = { brilliant: "Brilliant!", great: "Great!" };
function flourish(mv) {
  if (!FLOURISH[mv.cls] || !CLASSES[mv.cls]) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const sq = el.board.querySelector('[data-sq="' + mv.to + '"]');
  if (!sq) return;
  // Where the square sits on screen decides which way the label points, so it
  // never spills off the board edge.
  const file = mv.to.charCodeAt(0) - 97, rank = +mv.to[1];
  const col = state.flip ? 7 - file : file;
  const row = state.flip ? rank - 1 : 8 - rank;

  const wrap = document.createElement("div");
  wrap.className = "flourish";
  wrap.style.setProperty("--fl-col", "var(" + CLASSES[mv.cls].v + ")");
  const fill = document.createElement("div"); fill.className = "fl-fill";
  const glyph = document.createElement("div"); glyph.className = "fl-glyph";
  glyph.innerHTML = glyphSvg(mv.cls);
  glyph.dataset.g = CLASSES[mv.cls].g;
  const bubble = document.createElement("div"); bubble.className = "fl-bubble"; bubble.textContent = FLOURISH[mv.cls];
  if (row === 0) bubble.classList.add("below");
  if (col <= 1) bubble.classList.add("right");
  else if (col >= 6) bubble.classList.add("left");
  wrap.append(fill, glyph, bubble);
  sq.appendChild(wrap);
  setTimeout(() => wrap.remove(), 1450);
}

function drawBoard() {
  const fen = currentFen();
  let lastMove = null, badge = null;
  const arrows = [];
  if (state.explore) {
    const h = state.explore.chess.history({ verbose: true });
    const last = h[h.length - 1];
    if (last) lastMove = { from: last.from, to: last.to };
    if (state.explore.arrow) arrows.push({ from: state.explore.arrow.from, to: state.explore.arrow.to, color: "#f7b34c" });
  } else if (state.ply > 0) {
    const mv = state.moves[state.ply - 1];
    lastMove = { from: mv.from, to: mv.to };
    if (state.reviewed) badge = { square: mv.to, cls: mv.cls };
  }
  const hlClass = badge ? badge.cls : null;
  const targets = state.selected ? legalTargets(fen, state.selected) : [];
  for (const a of state.userArrows) arrows.push(a);          // user annotations on top
  if (state.arrowPreview) arrows.push(state.arrowPreview);   // the one being dragged now
  renderBoard(el.board, fen, {
    flip: state.flip, lastMove, badge, hlClass, selected: state.selected, targets, arrows,
    marks: state.explain && state.explore?.arrow
      ? [...state.userMarks, { square: state.explore.arrow.to, color: "#f7b34c" }] : state.userMarks,
    onSquareClick: onSquareClick,
    onSquareDown: onSquareDown,
  });
  hoverSq = null;                    // the squares were just rebuilt
  renderMaterial(fen);
}

function legalTargets(fen, sq) {
  try {
    const c = new Chess(fen);
    return c.moves({ square: sq, verbose: true }).map((m) => m.to);
  } catch (e) { return []; }
}

// ---------- navigation ----------
function goto(ply) {
  const prev = state.ply;
  clearUserDrawings();          // annotations belong to the position you drew them on
  if (state.explain) { state.explain = null; el.explainBar.classList.add("hidden"); }
  playToken++;
  state.ply = Math.max(0, Math.min(state.moves.length, ply));
  state.selected = null;
  drawBoard();
  if (state.ply === prev + 1 && state.ply > 0) {
    const m = state.moves[state.ply - 1]; animateMove(m.from, m.to); playMoveSound(m);
    if (state.reviewed) { flourish(m); celebrateSound(m.cls); }
  } else if (state.ply === prev - 1 && prev > 0) {
    const m = state.moves[prev - 1]; animateMove(m.to, m.from); playMoveSound(m);
  }
  renderReadout();
  renderAssessment();
  // eval bar: prefer reviewed data, else let live analysis fill it in.
  if (state.reviewed && state.ply > 0) {
    const mv = state.moves[state.ply - 1];
    updateEvalBar(mv.cpWhite, mv.mateWhite);
  } else if (state.ply === 0) {
    updateEvalBar(20, null);
  }
  document.querySelectorAll(".mv.active").forEach(cell => {
    cell.classList.remove("active");
    cell.removeAttribute("aria-current");
  });
  markMoment();
  const selectedMove = el.movelist.querySelector('[data-ply="' + state.ply + '"]');
  if (selectedMove) {
    selectedMove.classList.add("active");
    selectedMove.setAttribute("aria-current", "step");
    scrollToMove(selectedMove);
  }
  drawTimeGraph();
  drawEvalGraph();
  restartLive();
}

// ---------- move exploration: click-to-move and drag-and-drop ----------

// Play from -> to on the exploration board. `animate` is off for drags, where
// the user's hand has already carried the piece across.
function tryPlayMove(from, to, animate) {
  const fen = currentFen();
  const c = new Chess(fen);
  let mv;
  try { mv = c.move({ from, to, promotion: "q" }); }
  catch (e) { return false; }        // not a legal move
  if (!mv) return false;

  if (!state.explore) state.explore = { base: fen, chess: new Chess(fen) };
  state.explore.chess.move({ from, to, promotion: "q" });
  state.explore.arrow = null;
  state.selected = null;
  el.exploreBar.classList.remove("hidden");
  renderExploreLine();
  drawBoard();
  if (animate) animateMove(from, to);
  playMoveSound(mv);
  renderReadout(); renderAssessment(); restartLive();
  return true;
}

function pieceCanMove(fen, square) {
  const c = new Chess(fen);
  const piece = c.get(square);
  if (!piece || piece.color !== (fen.split(" ")[1] || "w")) return false;
  return true;
}

let lastDropAt = 0;   // swallows the click a completed drag leaves behind

function onSquareClick(name) {
  if (state.reviewing) return;
  if (Date.now() - lastDropAt < 250) return;
  clearUserDrawings();               // any left click wipes the drawn annotations
  playToken++;
  const fen = currentFen();
  if (state.selected && state.selected !== name && tryPlayMove(state.selected, name, true)) return;
  state.selected = pieceCanMove(fen, name) ? name : null;
  drawBoard();
}

// ---------- dragging ----------
// The piece stays in its square and is carried by a transform, so the board
// keeps its layout; on drop we hand off to the same tryPlayMove as clicking.
let drag = null;
let hoverSq = null;

function squareAt(x, y) {
  const r = el.board.getBoundingClientRect();
  if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) return null;
  const dc = Math.floor(((x - r.left) / r.width) * 8);
  const dr = Math.floor(((y - r.top) / r.height) * 8);
  const file = state.flip ? 7 - dc : dc;
  const rank = state.flip ? dr + 1 : 8 - dr;
  return "abcdefgh"[file] + rank;
}
function setHover(name) {
  if (hoverSq === name) return;
  const prev = hoverSq && el.board.querySelector('[data-sq="' + hoverSq + '"]');
  if (prev) prev.classList.remove("over");
  hoverSq = name;
  const next = name && el.board.querySelector('[data-sq="' + name + '"]');
  if (next) next.classList.add("over");
}
function carry(x, y) {
  const { pc, home } = drag;
  pc.style.transform = "translate(" + (x - home.x) + "px," + (y - home.y) + "px) scale(1.06)";
}

function onSquareDown(name, ev) {
  if (ev.button === 2) { startArrow(name, ev); return; }  // right button = draw an arrow / mark
  if (ev.button > 0 || state.reviewing || drag) return;   // left button / primary touch only
  if (!pieceCanMove(currentFen(), name)) return;          // not your piece: leave it to click
  clearUserDrawings();                                    // starting a move wipes annotations

  playToken++;
  state.selected = name;
  drawBoard();                       // paints the selection and the legal targets

  // drawBoard() rebuilt the squares, so grab the piece element that exists now.
  const sq = el.board.querySelector('[data-sq="' + name + '"]');
  const pc = sq && sq.querySelector(".pc");
  if (!pc) return;

  const r = sq.getBoundingClientRect();
  drag = { from: name, pc, moved: false, home: { x: r.left + r.width / 2, y: r.top + r.height / 2 } };
  pc.classList.add("dragging");
  carry(ev.clientX, ev.clientY);
  setHover(name);

  window.addEventListener("pointermove", onDragMove);
  window.addEventListener("pointerup", onDragEnd);
  window.addEventListener("pointercancel", onDragEnd);
  ev.preventDefault();               // no text selection / native image drag
}

function onDragMove(ev) {
  if (!drag) return;
  drag.moved = true;
  carry(ev.clientX, ev.clientY);
  setHover(squareAt(ev.clientX, ev.clientY));
}

function onDragEnd(ev) {
  if (!drag) return;
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", onDragEnd);
  window.removeEventListener("pointercancel", onDragEnd);

  const { from, pc, moved } = drag;
  const to = ev.type === "pointercancel" ? null : squareAt(ev.clientX, ev.clientY);
  pc.classList.remove("dragging");
  pc.style.transform = "";
  setHover(null);
  drag = null;

  // A press with no travel is just a click-select — keep the piece selected so
  // the user can finish the move by clicking the destination.
  if (!moved || !to || to === from) return;

  lastDropAt = Date.now();
  if (!tryPlayMove(from, to, false)) {
    state.selected = null;           // dropped somewhere illegal: put it back
    drawBoard();
  }
}

// ---------- right-click annotations (arrows + square marks) ----------
// Right-drag draws an arrow; a right-click without travel marks a square.
// Drawing the same shape again toggles it off; a modifier key picks the colour
// (Chess.com / Lichess convention). Any left click or navigation clears them.
let arrowDraw = null;
const ARROW_COLORS = { none: "#15781b", shift: "#a02c2c", alt: "#1f6fb0", ctrl: "#e0a53f" };
function arrowColor(ev) {
  if (ev.shiftKey) return ARROW_COLORS.shift;
  if (ev.altKey) return ARROW_COLORS.alt;
  if (ev.ctrlKey || ev.metaKey) return ARROW_COLORS.ctrl;
  return ARROW_COLORS.none;
}
function clearUserDrawings() {
  if (!state.userArrows.length && !state.userMarks.length && !state.arrowPreview) return false;
  state.userArrows = []; state.userMarks = []; state.arrowPreview = null;
  return true;
}
function startArrow(name, ev) {
  ev.preventDefault();
  arrowDraw = { from: name, previewTo: null };
  window.addEventListener("pointermove", onArrowMove);
  window.addEventListener("pointerup", onArrowUp);
  window.addEventListener("pointercancel", onArrowCancel);
}
function onArrowMove(ev) {
  if (!arrowDraw) return;
  const to = squareAt(ev.clientX, ev.clientY);
  if (to === arrowDraw.previewTo) return;               // only redraw when the target square changes
  arrowDraw.previewTo = to;
  state.arrowPreview = to && to !== arrowDraw.from ? { from: arrowDraw.from, to, color: arrowColor(ev) } : null;
  drawBoard();
}
function onArrowUp(ev) {
  endArrowListeners();
  const from = arrowDraw && arrowDraw.from;
  arrowDraw = null;
  state.arrowPreview = null;
  if (from) {
    const to = squareAt(ev.clientX, ev.clientY);
    const color = arrowColor(ev);
    if (to === from) toggleMark(from, color);
    else if (to) toggleArrow(from, to, color);
  }
  drawBoard();
}
function onArrowCancel() { endArrowListeners(); arrowDraw = null; state.arrowPreview = null; drawBoard(); }
function endArrowListeners() {
  window.removeEventListener("pointermove", onArrowMove);
  window.removeEventListener("pointerup", onArrowUp);
  window.removeEventListener("pointercancel", onArrowCancel);
}
function toggleArrow(from, to, color) {
  const i = state.userArrows.findIndex((a) => a.from === from && a.to === to);
  if (i < 0) state.userArrows.push({ from, to, color });
  else if (state.userArrows[i].color === color) state.userArrows.splice(i, 1);   // same again -> remove
  else state.userArrows[i].color = color;                                        // different colour -> recolour
}
function toggleMark(square, color) {
  const i = state.userMarks.findIndex((m) => m.square === square);
  if (i < 0) state.userMarks.push({ square, color });
  else if (state.userMarks[i].color === color) state.userMarks.splice(i, 1);
  else state.userMarks[i].color = color;
}

function renderExploreLine() {
  if (!state.explore) { el.exploreBar.classList.add("hidden"); return; }
  const sans = state.explore.chess.history();
  el.exploreTxt.textContent = formatPvSan(state.explore.base, sans) || "—";
}

function returnToGame() {
  state.explore = null;
  state.selected = null;
  el.exploreBar.classList.add("hidden");
  goto(state.ply);
}

// searches (overlapping stop/position/go corrupts the WASM engine).
let liveGen = 0;
let liveTimer = null;
// ---------- opening explorer / endgame tablebase (js/explorer.js) ----------
// A bonus panel: what humans play here (Lichess DB), or perfect play once the board
// is down to seven pieces (tablebase). It steps aside without a fuss when offline.
let explorerTimer = null, explorerGen = 0;
const explorerCache = new Map();   // "fen|band" -> normalized result, for this session

function explorerVisible() {
  if (!state.booted || document.hidden) return false;
  if (!state.moves.length) return !!state.explore || state.startFen !== DEFAULT_FEN;
  const phase = state.moves[state.ply]?.phase || phaseOf(currentFen(), state.ply + 1, 12);
  return phase === "opening" || currentFen().split(" ")[0].replace(/[^a-z]/gi, "").length <= 7;
}

function refreshExplorer() {
  clearTimeout(explorerTimer);
  const gen = ++explorerGen;
  $("explorerBtn").classList.add("hidden");
  if (!explorerVisible()) { el.explorerCard.hidePopover(); return; }
  const fen = currentFen();
  const band = RATING_BANDS.find((b) => b.id === state.explorerBand) || RATING_BANDS[1];
  const key = fen + "|" + band.id;
  if (explorerCache.has(key)) { renderExplorer(explorerCache.get(key), fen); return; }
  // Debounce: arrowing quickly through a game must not fire a request per ply.
  explorerTimer = setTimeout(async () => {
    if (gen !== explorerGen) return;
    try {
      const data = await lookupPosition(fen, { ratings: band.ratings });
      explorerCache.set(key, data);
      if (gen === explorerGen) renderExplorer(data, fen);
    } catch (e) {
      if (gen === explorerGen) el.explorerCard.hidePopover();
    }
  }, 260);
}

const pct = (x) => Math.round(x * 100);
const fmtCount = (n) => (n >= 10000 ? Math.round(n / 1000) + "k" : n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n));

function renderExplorer(data, fen) {
  $("explorerBtn").classList.remove("hidden");
  $("explorerBtn").textContent = data.kind === "tablebase" ? "Tablebase" : "Opening explorer";
  if (data.kind === "tablebase") renderTablebase(data, fen);
  else renderOpeningExplorer(data, fen);
  el.explorerBody.querySelectorAll(".exrow").forEach((btn) =>
    (btn.onclick = () => playLine(fen, [btn.dataset.uci])));   // click a move = play it on the board
}

function renderOpeningExplorer(data, fen) {
  el.explorerTitle.textContent = "Opening explorer";
  el.explorerRating.style.visibility = "visible";
  if (!data.total || !data.moves.length) {
    el.explorerBody.innerHTML = "";
    el.explorerNote.textContent = "No games at this position in that rating band.";
    return;
  }
  el.explorerBody.innerHTML = data.moves.slice(0, 8).map((m) =>
    '<button class="exrow" data-uci="' + m.uci + '">' +
      '<span class="exsan">' + esc(m.san) + "</span>" +
      '<span class="exshare">' + pct(m.share) + "%</span>" +
      '<span class="wdl"><i class="w" style="width:' + pct(m.white) + '%"></i>' +
        '<i class="d" style="width:' + pct(m.draws) + '%"></i>' +
        '<i class="b" style="width:' + pct(m.black) + '%"></i></span>' +
      '<span class="excount">' + fmtCount(m.total) + "</span></button>").join("");
  const op = data.opening ? esc(data.opening.name) + " · " : "";
  el.explorerNote.textContent = op + "bars are white / draw / black results; % is how often the move is played here.";
}

const TB_LABEL = { win: "Winning", loss: "Losing", draw: "Drawn",
  "cursed-win": "Winning (50-move)", "blessed-loss": "Losing (50-move)",
  "maybe-win": "Winning", "maybe-loss": "Losing", unknown: "Unknown" };

function renderTablebase(data, fen) {
  el.explorerTitle.textContent = "Endgame tablebase";
  el.explorerRating.style.visibility = "hidden";   // rating is irrelevant to perfect play
  const verdict = data.checkmate ? "Checkmate" : data.stalemate ? "Stalemate"
    : (TB_LABEL[data.category] || "Unknown");
  const dtz = (data.dtz != null && !data.checkmate && !data.stalemate)
    ? ' <span class="dim">· ' + Math.abs(data.dtz) + " to zeroing</span>" : "";
  const rows = data.moves.map((m) =>
    '<button class="exrow tb" data-uci="' + m.uci + '">' +
      '<span class="exsan">' + esc(m.san) + "</span>" +
      '<span class="tbres ' + (m.result || "") + '">' + (TB_LABEL[m.result] || m.result || "") + "</span>" +
      (m.dtz != null ? '<span class="excount">' + Math.abs(m.dtz) + "</span>" : "") +
    "</button>").join("");
  el.explorerBody.innerHTML =
    '<div class="tbverdict ' + (data.category || "") + '">' + verdict + dtz + "</div>" + rows;
  el.explorerNote.textContent = "Perfect play, from Lichess's 7-piece tablebase. Distance is to the next pawn move or capture, not to mate.";
}

function initExplorerUi() {
  el.explorerRating.innerHTML = RATING_BANDS.map((b) =>
    '<option value="' + b.id + '">' + b.label + "</option>").join("");
  el.explorerRating.value = state.explorerBand;
  el.explorerRating.onchange = () => {
    state.explorerBand = el.explorerRating.value;
    try { localStorage.setItem("ca_explorer_band", state.explorerBand); } catch (e) { /* private mode */ }
    refreshExplorer();
  };
}

// Manual position editor
const EDIT_PIECES = ["K", "Q", "R", "B", "N", "P", "k", "q", "r", "b", "n", "p"];
function fenToGrid(fen) {
  return fen.split(" ")[0].split("/").map((fr) => {
    const a = [];
    for (const ch of fr) { if (/\d/.test(ch)) for (let i = 0; i < +ch; i++) a.push(null); else a.push(ch); }
    return a;
  });
}
const emptyGrid = () => Array.from({ length: 8 }, () => Array(8).fill(null));

function openEditor(grid, note) {
  state.editor = { grid: grid.map((r) => r.slice()), stm: "w", flip: false, brush: "P" };
  el.editNote.textContent = note ||
    "Pick a piece, then click squares to place it. Choose ⌫ to erase. Set who is to move, then analyze.";
  el.edErr.classList.add("hidden");
  el.editorCard.classList.remove("hidden");
  renderPalette();
  renderEditor();
  el.editorCard.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
function closeEditor() { state.editor = null; el.editorCard.classList.add("hidden"); }

function renderPalette() {
  const ed = state.editor;
  const mk = (code) => {
    const b = document.createElement("button");
    b.className = "palp" + (ed.brush === code ? " on" : "");
    b.dataset.code = code;
    if (code === "") { b.classList.add("eraser"); b.textContent = "⌫"; b.title = "Erase"; }
    else {
      const pc = document.createElement("div");
      pc.className = "pc";
      pc.style.backgroundImage = "url('vendor/pieces/cburnett/" +
        (code === code.toUpperCase() ? "w" : "b") + code.toUpperCase() + ".svg')";
      b.appendChild(pc);
    }
    b.onclick = () => { state.editor.brush = code; renderPalette(); };
    return b;
  };
  el.palette.innerHTML = "";
  for (const c of EDIT_PIECES) el.palette.appendChild(mk(c));
  el.palette.appendChild(mk(""));   // eraser
}
function renderEditor() {
  const ed = state.editor;
  renderBoard(el.editorBoard, gridToFen(ed.grid, ed.stm), { flip: ed.flip, onSquareClick: stampSquare });
  el.edWhite.classList.toggle("on", ed.stm === "w");
  el.edBlack.classList.toggle("on", ed.stm === "b");
}
function stampSquare(name) {
  const ed = state.editor;
  const c = name.charCodeAt(0) - 97, r = 8 - +name[1];
  ed.grid[r][c] = ed.brush === "" ? null : ed.brush;
  el.edErr.classList.add("hidden");
  renderEditor();
}
function analyzeEditor() {
  const ed = state.editor;
  const fen = gridToFen(ed.grid, ed.stm);
  try { new Chess(fen); }
  catch (e) {
    const msg = /king/i.test(e.message || "") ? "each side needs exactly one king."
      : (e.message || "check the pieces.").replace(/^.*FEN:\s*/i, "");
    el.edErr.textContent = "That position isn't legal — " + msg;
    el.edErr.classList.remove("hidden");
    return;
  }
  const flip = ed.flip;
  el.fenInput.value = fen;
  closeEditor();
  loadGame({ headers: { White: "White", Black: "Black" }, moves: [], startFen: fen });
  state.flip = flip;
  drawBoard();
}

function restartLive() {
  clearTimeout(liveTimer);
  // The human-move panel follows the same board position, but not the engine on/off
  // toggle — someone who muted the engine may still want the opening stats — so it
  // refreshes here, before the live-engine guard below.
  refreshExplorer();
  if (!state.booted || !state.live || state.reviewing || document.hidden) return;
  const gen = ++liveGen;
  liveTimer = setTimeout(async () => {
    if (gen !== liveGen || state.reviewing || !state.live || document.hidden) return;
    const fen = currentFen();
    await state.engine.stopLive();          // fully settle the previous search
    if (gen !== liveGen || state.reviewing) return; // superseded / review started while stopping
    await state.engine.live(fen, {
      multipv: state.liveLines,
      depth: LIVE_DEPTH,
      onUpdate: (lines) => { if (gen === liveGen) renderLive(fen, lines); },
    });
  }, 90);
}

// A tab you are not looking at must not analyse. Even a depth-capped search restarts
// on every navigation, and a background tab left open on a game was the other half of
// the "laptop is hot" complaint. Picks straight back up when you return.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearTimeout(liveTimer); liveGen++;     // cancel anything pending
    if (state.engine) state.engine.stopLive();
  } else {
    restartLive();
  }
});
function renderLive(fen, lines) {
  if (!lines.length) return;
  const top = lines[0];
  el.liveDepth.textContent = "depth " + top.depth + (top.seldepth ? "/" + top.seldepth : "");
  el.liveEval.textContent = fmtEval(top.cp, top.mate);
  el.liveEval.style.color = wpFromNode(top.cp, top.mate) >= 50 ? "var(--ink)" : "var(--muted)";
  // fill eval bar live only when not showing reviewed eval
  if (!(state.reviewed && state.ply > 0 && !state.explore)) updateEvalBar(top.cp, top.mate);
  el.liveLinesBox.innerHTML = "";
  for (const ln of lines) {
    const sans = pvToSan(fen, ln.pv);
    const div = document.createElement("div");
    div.className = "liveline";
    div.title = "Play the next move of this line";
    div.innerHTML =
      '<span class="lev">' + fmtEval(ln.cp, ln.mate) + "</span>" +
      '<span class="lpv">' + formatPvSan(fen, sans) + "</span>";
    const pv = ln.pv.slice();
    div.addEventListener("click", () => playLine(fen, pv));
    el.liveLinesBox.appendChild(div);
  }
}

// ---------- review ----------
async function runReview() {
  if (!state.moves.length || !state.booted || state.reviewing) return;

  // A review is a pure function of (game, depth, engine), so the same game at the same
  // depth never has to be analysed twice. Re-opening a game used to re-run ~100 engine
  // searches; now it comes back instantly.
  const key = reviewKey({
    startFen: state.startFen, moves: state.moves,
    depth: state.reviewDepth, engine: state.engine.name,
  });
  $("retryStart").disabled = true;
  state.reviewing = true;
  clearTimeout(liveTimer); liveGen++;   // cancel any pending live search
  state.cancel = { cancelled: false };
  el.reviewBtn.textContent = "Cancel";
  el.reviewBtn.classList.add("cancel");
  el.progress.classList.remove("hidden");
  const signal = state.cancel;
  const extras = [];
  const depth = state.reviewDepth;
  const moves = state.moves;
  const total = moves.length + 1;
  el.reviewError.classList.add("hidden");
  el.progressTxt.textContent = "Preparing analysis…";
  el.depthSel.disabled = true;
  let res;
  try {
    const cached = await getCached(key);
    if (signal.cancelled) return;
    if (cached) { applyReview(cached, true); return; }
    await state.engine.stopLive();
    if (signal.cancelled) return;
    for (let i = 1; i < poolSize(); i++) extras.push(new Engine(ENGINE_URL()));
    await Promise.all(extras.map(e => e.boot().catch(() => null)));
    if (signal.cancelled) return;
    const pool = [state.engine, ...extras.filter(e => e.booted)];
    res = await reviewGame(pool, moves, state.startFen, {
      depth, signal,
      onProgress: d => {
        if (signal.cancelled) return;
        el.progressBar.style.transform = "scaleX(" + d / total + ")";
        el.progressTxt.textContent = "Analyzing " + d + " / " + total + " positions (depth " +
          depth + (pool.length > 1 ? ", " + pool.length + " engines" : "") + ")";
      },
    });
  } catch (error) {
    if (!signal.cancelled) {
      console.error(error);
      el.reviewError.textContent = "Analysis stopped. Try again at a lower depth.";
      el.reviewError.classList.remove("hidden");
    }
  } finally {
    for (const e of extras) e.quit();
    $("retryStart").disabled = false;
    el.depthSel.disabled = false;
    state.reviewing = false;
    el.reviewBtn.disabled = !state.moves.length || !state.booted;
    el.reviewBtn.textContent = state.reviewed ? "Reanalyze" : "Analyze game";
    el.reviewBtn.classList.remove("cancel");
    el.progress.classList.add("hidden");
    el.progressBar.style.transform = "scaleX(0)";
    if (!res || signal.cancelled) restartLive();
  }
  if (!res || signal.cancelled) return;
  // Only a COMPLETE review is worth remembering — a cancelled one returns null above.
  // The pool size is deliberately NOT in the cache key: a review is now bit-identical
  // on one engine or eight, so a cached result stays valid on any machine.
  putCached(key, res);
  applyReview(res, false);
}

function applyReview(res, fromCache) {
  // The engine cache is keyed by moves, independent of clock annotations.
  if (fromCache) {
    res.moves.forEach((m, i) => {
      const { clock, beforeClock, spent } = state.moves[i];
      Object.assign(m, { clock, beforeClock, spent });
    });
  }
  state.review = res;
  state.moves = res.moves;
  updateRetry(res.moves, state.flip);
  el.reviewBtn.textContent = "Reanalyze";
  state.reviewed = true;
  window.__moves = res.moves;        // test hook: lets the suite read classifications + motifs
  window.__fromCache = fromCache;    // test hook: did this review come back without the engine?
  renderSummary();
  renderMoments("both");
  showMoveView(false);
  renderMoveList();
  goto(state.ply);
}


// ---------- engine boot ----------
const ENGINE_URL = () => new URL("../vendor/stockfish/stockfish-18-lite-single.js", import.meta.url);

// How many engines to review with. A review is ~100 INDEPENDENT positions, so it scales
// across separate single-threaded engines (measured 3.5x on six; see docs/NOTES.md — and
// note this is the OPPOSITE of Threads>1 inside one engine, which measured 5-6x SLOWER).
//
// The pool is built for a review and torn down after it. Each engine is its own WASM
// instance holding its own hash, so keeping six alive would cost hundreds of MB to sit
// idle — for a machine that is not reviewing anything. One engine stays, for the live
// panel; the rest exist only while the progress bar is on screen.
function poolSize() {
  const cores = navigator.hardwareConcurrency || 2;
  const lowMem = navigator.deviceMemory && navigator.deviceMemory <= 4;
  return Math.max(1, Math.min(lowMem ? 2 : 6, cores - 1));
}

async function boot() {
  state.engine = new Engine(ENGINE_URL());
  el.engineStatus.textContent = "loading engine (~7 MB)…";
  await state.engine.boot();
  state.booted = true;
  el.engineName.textContent = state.engine.name || "Stockfish 18";
  el.engineStatus.textContent = "ready";
  el.engineStatus.classList.add("ok");
  el.reviewBtn.disabled = !state.moves.length;
  restartLive();
}

// ---------- wire up UI ----------
function bind() {
  $("bStart").onclick = () => { state.explore = null; el.exploreBar.classList.add("hidden"); goto(0); };
  $("bPrev").onclick = () => { state.explore = null; el.exploreBar.classList.add("hidden"); goto(state.ply - 1); };
  $("bNext").onclick = () => { state.explore = null; el.exploreBar.classList.add("hidden"); goto(state.ply + 1); };
  $("bEnd").onclick = () => { state.explore = null; el.exploreBar.classList.add("hidden"); goto(state.moves.length); };
  $("bFlip").onclick = () => { state.flip = !state.flip; drawBoard(); };
  // Right-clicking the board draws arrows instead of opening the context menu.
  el.board.addEventListener("contextmenu", (e) => e.preventDefault());
  $("returnGame").onclick = returnToGame;
  el.explainPrev.onclick = () => explainStep(-1);
  el.explainNext.onclick = () => explainStep(1);
  el.explainDone.onclick = exitExplain;

  for (const button of document.querySelectorAll(".momentFilters button")) {
    button.onclick = () => {
      renderMoments(button.dataset.side);
      drawEvalGraph();
    };
  }
  for (const button of document.querySelectorAll("#gameStats .statsSwitch button")) {
    button.onclick = () => showStats(button.getAttribute("aria-controls"));
  }
  $("showMoves").onclick = () => showMoveView(false);
  $("showMoments").onclick = () => showMoveView(true);
  $("jumpError").onclick = jumpError;
  el.reviewBtn.onclick = () => {
    if (!state.reviewing) return runReview();
    state.cancel.cancelled = true;
    el.reviewBtn.disabled = true;
    el.reviewBtn.textContent = "Cancelling…";
  };
  initExplorerUi();

  el.scanBtn.onclick = () => openEditor(emptyGrid(),
    "Build a position: pick a piece and click squares. Choose ⌫ to erase. Set who's to move, then analyze.");
  el.edWhite.onclick = () => { if (state.editor) { state.editor.stm = "w"; renderEditor(); } };
  el.edBlack.onclick = () => { if (state.editor) { state.editor.stm = "b"; renderEditor(); } };
  el.edFlip.onclick = () => { if (state.editor) { state.editor.flip = !state.editor.flip; renderEditor(); } };
  el.edClear.onclick = () => { if (state.editor) { state.editor.grid = emptyGrid(); renderEditor(); } };
  el.edStart.onclick = () => { if (state.editor) { state.editor.grid = fenToGrid(DEFAULT_FEN); renderEditor(); } };
  el.edAnalyze.onclick = analyzeEditor;
  el.edCancel.onclick = closeEditor;
  $("loadPgn").onclick = () => {
    const txt = el.pgnInput.value.trim();
    if (!txt) return;
    // A link dropped in the PGN box should work too, rather than fail to parse.
    if (looksLikeUrl(txt)) { el.userInput.value = txt; openGameFromLink(txt); return; }
    try { loadGame(parseGame(txt)); }
    catch (e) { alert("Could not parse PGN:\n" + e.message); }
  };
  $("loadFen").onclick = () => {
    const fen = el.fenInput.value.trim();
    if (!fen) return;
    try {
      new Chess(fen); // validates
      loadGame({ headers: { White: "Position", Black: "analysis" }, moves: [], startFen: fen });
    } catch (e) { alert("Invalid FEN:\n" + e.message); }
  };
  $("loadSample").onclick = () => { el.pgnInput.value = SAMPLE_PGN; loadGame(parseGame(SAMPLE_PGN)); };

  el.impToggle.onclick = () => {
    setImportOpen(true);
    el.userInput.focus({ preventScroll: true });
    document.querySelector(".import").scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  el.siteSel.value = state.acct.site;
  el.userInput.value = state.acct.user;
  el.loadUser.onclick = loadFromInput;
  el.userInput.addEventListener("keydown", (e) => { if (e.key === "Enter") loadFromInput(); });
  el.siteSel.onchange = () => {
    // The listed games belong to the previous site — drop them.
    state.acct.site = el.siteSel.value;
    state.acct.games = [];
    state.acct.activeId = null;
    renderGameList();
    setAcctMsg("", false);
  };
  $("pgnFile").onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => { el.pgnInput.value = r.result; try { loadGame(parseGame(r.result)); } catch (err) { alert(err.message); } };
    r.readAsText(f);
  };

  el.depthSel.onchange = () => { state.reviewDepth = +el.depthSel.value; };
  el.linesSel.onchange = () => { state.liveLines = +el.linesSel.value; restartLive(); };
  el.liveToggle.onclick = () => {
    state.live = !state.live;
    el.liveToggle.classList.toggle("on", state.live);
    el.liveToggle.textContent = state.live ? "Engine: on" : "Engine: off";
    el.live.classList.toggle("off", !state.live);
    if (state.live) restartLive(); else state.engine && state.engine.stopLive();
  };
  const timeBarPly = e => {
    const r = el.timeGraph.getBoundingClientRect();
    const n = state.moves.length;
    const padding = 2 * r.width / Math.max(300, r.width);
    const fraction = (e.clientX - r.left - padding) / (r.width - 2 * padding);
    return Math.max(1, Math.min(n, 1 + Math.floor(fraction * n)));
  };
  el.evalGraph.addEventListener("click", e => {
    if (!state.reviewed) return;
    const r = el.evalGraph.getBoundingClientRect();
    openReviewedMove(Math.round((e.clientX - r.left) * state.moves.length / r.width));
  });
  el.timeGraph.addEventListener("click", e => openReviewedMove(timeBarPly(e)));
  el.timeGraph.addEventListener("pointermove", e => showTimeReading(timeBarPly(e)));
  el.timeGraph.addEventListener("pointerleave", () => showTimeReading(state.ply));
  window.addEventListener("resize", () => { drawEvalGraph(); drawTimeGraph(); });

  el.soundToggle.classList.toggle("on", state.sound);
  el.soundToggle.onclick = () => {
    state.sound = !state.sound;
    el.soundToggle.classList.toggle("on", state.sound);
    try { localStorage.setItem("ca_sound", state.sound ? "1" : "0"); } catch (e) { /* ignore */ }
    if (state.sound) playMoveSound({ san: "e4" }); // preview the sound when enabling
  };
  el.shareBtn.onclick = copyShareLink;
  // Pasting a share link into an already-open tab should load that game.
  window.addEventListener("hashchange", () => { loadFromHash(); });

  $("themeToggle").onclick = () => {
    const cur = document.documentElement.getAttribute("data-theme");
    const next = cur === "dark" ? "light" : cur === "light" ? "dark"
      : (matchMedia("(prefers-color-scheme: dark)").matches ? "light" : "dark");
    document.documentElement.setAttribute("data-theme", next);
  };

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.moves.length && !el.impBody.classList.contains("hidden")) {
      closeEditor();
      setImportOpen(false);
      return;
    }
    if (document.querySelector(":popover-open")) return;
    if ($("retry").open || e.target.tagName === "SELECT") return;
    if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT") return;
    // While explaining, the arrows drive the walk-through, not the game.
    if (state.explain) {
      if (e.key === "ArrowLeft") { explainStep(-1); e.preventDefault(); }
      else if (e.key === "ArrowRight") { explainStep(1); e.preventDefault(); }
      else if (e.key === "Escape" || e.key === "Enter") { exitExplain(); e.preventDefault(); }
      return;
    }
    if (e.key === "ArrowLeft") { $("bPrev").click(); e.preventDefault(); }
    else if (e.key === "ArrowRight") { $("bNext").click(); e.preventDefault(); }
    else if (e.key === "Home") { $("bStart").click(); e.preventDefault(); }
    else if (e.key === "End") { $("bEnd").click(); e.preventDefault(); }
    else if (e.key === "f") $("bFlip").click();
  });

  $("closeImport").onclick = () => setImportOpen(false);
  for (const button of document.querySelectorAll("#views button")) {
    button.onclick = () => selectView(button.dataset.view);
  }
}

function selectView(view) {
  workspace.dataset.view = view;
  for (const button of document.querySelectorAll("#views button")) {
    button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }
  if (view === "stats") { drawEvalGraph(); drawTimeGraph(); }
}

const classNotes = {
    brilliant: "A strong sacrifice", great: "A critical find", best: "The engine’s top choice",
    excellent: "Close to the best move", good: "A solid alternative", book: "Known opening theory",
    inaccuracy: "A small loss of chances", mistake: "A costly move", blunder: "A major swing",
};
// ---------- init ----------
bind();
el.depthSel.value = String(state.reviewDepth);
el.linesSel.value = String(state.liveLines);
// A shared #g= / #z= / #pgn= / #fen= link loads that game; otherwise start empty.
loadFromHash().then((loaded) => {
  if (!loaded) loadGame({ headers: {}, moves: [], startFen: DEFAULT_FEN });
});
boot();
