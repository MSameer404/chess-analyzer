import { Chess } from "../vendor/chess.js?v=36";
import { accuracy } from "./review.js?v=39";

export function control(value) {
  const match = /^(\d+)(?:\+(\d+))?$/.exec(value);
  if (!match) return null;
  const base = Number(match[1]), inc = Number(match[2] || 0);
  if (!base && !inc) return null;
  return {
    base, inc,
    pressure: Math.max(2 * inc, Math.min(60, Math.ceil(base / 10))),
    quick: Math.min(3, Math.max(1, base / 100)),
    long: Math.max(10, Math.ceil(base / 20), 2 * inc),
  };
}

// Join by position (including move number) so a missing clock never shifts
// subsequent annotations or charges the next move for two turns.
export function attachClocks(moves, comments, headers) {
  const tc = control(headers.TimeControl);
  const clocks = new Map();
  for (const {fen, comment} of comments) {
    const m = /\[%clk\s+(\d+):([0-5]?\d):([0-5]?\d(?:\.\d+)?)\]/.exec(comment);
    if (m) clocks.set(fen, +m[1] * 3600 + +m[2] * 60 + Number(m[3]));
  }
  moves.forEach((m, i) => {
    m.clock = clocks.get(m.fenAfter) ?? null;
    m.beforeClock = i >= 2 ? moves[i - 2].clock : headers.FEN ? null : tc?.base ?? null;
    if (m.clock == null || m.beforeClock == null) return;
    const elapsed = m.beforeClock - m.clock + (tc?.inc || 0);
    m.spent = elapsed < -0.1 ? null : Math.max(0, Math.round(elapsed * 10) / 10);
  });
}

export function timeStats(moves, color, tc) {
  const own = moves.filter(m => m.color === color);
  const timed = own.filter(m => m.spent != null);
  const total = timed.reduce((sum,m) => sum + m.spent, 0);
  const longest = timed.reduce((best,m) => !best || m.spent > best.spent ? m : best, null);
  const judged = own.filter(m => m.cls && m.cls !== "book" && m.beforeClock != null);
  const pressure = tc ? judged.filter(m => m.beforeClock <= tc.pressure) : [];
  // Count only positions with exactly one legal move. A familiar opening
  // or a large evaluation gap doesn't mean a decision was easy for a human.
  const forced = tc ? timed.filter(m => m.spent >= tc.long && new Chess(m.fenBefore).moves().length === 1) : [];
  const relaxed = tc ? judged.filter(m => m.beforeClock > tc.pressure && m.spent != null) : [];
  const rushed = relaxed.filter(m => m.spent <= tc.quick && ["mistake","blunder"].includes(m.cls));
  return { total, longest, forced, rushed, timed: timed.length, count: own.length,
    remaining: own.at(-1)?.clock, pressure: pressure.length,
    pressureAccuracy: pressure.length ? accuracy(pressure.map(m => m.loss)) : null };
}

function duration(value) {
  if (value == null) return "—";
  const tenths = Math.round(value * 10);
  const secs = Math.floor(tenths / 10);
  return Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0") +
    (tenths % 10 ? "." + tenths % 10 : "");
}

export function renderTimeDashboard(state, jump) {
  const box = document.getElementById("timeDashboard");
  box.replaceChildren();
  if (!state.hasClocks) return;
  const tc = control(state.headers.TimeControl);
  const sides = ["w","b"].map(c => timeStats(state.moves,c,tc));
  const add = (parent, tag, text) => {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.appendChild(el);
    return el;
  };
  const title = tc ? duration(tc.base) + (tc.inc ? " + " + tc.inc + "s per move" : " · No increment") : "Time control unavailable";
  add(box,"strong", title);
  const table = add(box, "table", "");
  const head = table.createTHead().insertRow();
  for (const name of ["Clock","White","Black"]) add(head,"th",name).scope = "col";
  const body = table.createTBody();
  function row(label, format, targets) {
    const tr = body.insertRow();
    add(tr,"th",label).scope = "row";
    for (const side of sides) {
      const cell = tr.insertCell();
      const list = targets?.(side);
      if (!list?.length) { cell.textContent = format(side); continue; }
      const button = add(cell, "button", format(side));
      button.title = "Go to " + list.map(m => m.moveNo + (m.color === "w" ? ". " : "... ") + m.san).join(", ");
      button.onclick = () => {
        const move = list.find(m => state.moves.indexOf(m) >= state.ply) || list[0];
        jump(state.moves.indexOf(move) + 1);
      };
    }
  }
  row("Timed moves", s => s.timed + "/" + s.count);
  row("Time used", s => s.timed ? duration(s.total) : "—");
  row("Average", s => s.timed ? (s.total/s.timed).toFixed(1) + "s" : "—");
  row("Longest think", s => duration(s.longest?.spent), s => s.longest ? [s.longest] : []);
  row("Last clock", s => duration(s.remaining));
  if (tc) {
    row("Long forced moves", s => s.timed ? s.forced.length : "—", s => s.forced);
    if (state.reviewed) {
      row("Rushed mistakes", s => s.timed ? s.rushed.length : "—", s => s.rushed);
      row("Pressure accuracy", s => s.pressure ? s.pressureAccuracy.toFixed(1) + "% (" + s.pressure + ")" : "—");
    }
  }
  const notes = add(box,"details","");
  add(notes,"summary","How timing is measured");
  add(notes,"p","Totals and averages cover timed moves only. Last clock is the reading after each player’s last move. Select an underlined value to visit its moves.");
  if (tc) {
    add(notes,"p","Long forced moves took at least " + tc.long + "s with only one legal move. Pressure starts at " + tc.pressure +
      "s remaining before a move. Accuracy excludes book moves. The count is in parentheses.");
    add(notes,"p","Rushed mistakes are mistakes or blunders played in " + tc.quick + "s or less outside pressure. These thresholds are estimates.");
    if (!state.reviewed) add(box,"p","Analyze the game for rushed mistakes and accuracy under pressure.");
  } else add(box,"p","Clock differences only. Increments are unknown, so times may be understated.");
}
