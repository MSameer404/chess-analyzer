// Explain only consequences visible on the board or in the reviewed engine lines.
import { Chess } from "../vendor/chess.js?v=36";

const names = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const side = color => color === "w" ? "White" : "Black";
const lessons = {
  "allowed-mate": "Check every forcing reply against your king before committing.",
  "missed-mate": "Start with checks and calculate every legal escape before considering quieter moves.",
  fork: "Look for checking squares that also attack a second piece.",
  "hung-piece": "Count attackers and legal recaptures on the landing square before moving.",
  "losing-exchange": "Play out the recaptures and compare the pieces each side gives up.",
  "missed-material": "Scan for loose pieces and calculate what can recapture.",
};

function play(board, uci) {
  try {
    return board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null; // A truncated or stale engine line must not interrupt navigation.
  }
}

// Called after playing a legal move. A geometric attack is not necessarily a
// winning capture, so describe the target without claiming the piece is lost.
export function describeStep(board, m) {
  const who = side(m.color);
  if (board.isCheckmate()) return who + " delivers checkmate with " + m.san + ".";
  if (board.isStalemate()) return m.san + " leaves no legal move and no check. Stalemate.";
  if (m.san.startsWith("O-O")) return who + " castles " +
    (m.san.startsWith("O-O-O") ? "queenside" : "kingside") + (board.isCheck() ? " with check." : ".");
  const subject = who + "’s " + names[m.piece] + " from " + m.from;
  let text = subject + (m.captured ? " takes the " + names[m.captured] +
    (m.flags.includes("e") ? " en passant on " : " on ") : " moves to ") + m.to;
  if (m.promotion) text += " and promotes to a " + names[m.promotion];
  if (board.isCheck()) text += " with check";
  const targets = board.board().flat().filter(p => p && p.color !== m.color &&
    "qrbn".includes(p.type) && board.attackers(p.square, m.color).includes(m.to));
  if (targets.length) {
    const target = targets.sort((a,b) => "qrbn".indexOf(a.type) - "qrbn".indexOf(b.type))[0];
    text += ". From " + m.to + " it attacks the " + names[target.type] + " on " + target.square;
  }
  return text + ".";
}

export function moveLesson(mv) {
  if (!mv.showBetter || !mv.afterLine?.length) return null;
  const board = new Chess(mv.fenAfter);
  const reply = play(board, mv.afterLine[0]);
  if (!reply) return null;
  const result = { reply: reply.san, consequence: describeStep(board, reply), alternative: "", lesson: "" };
  const capturedMover = reply.captured && reply.to === mv.to && !reply.flags.includes("e");
  const recaptures = reply.captured && board.moves({ verbose: true }).filter(m => m.to === reply.to && m.captured);
  const next = mv.afterLine[1] && !board.isGameOver() ? play(board, mv.afterLine[1]) : null;
  if (reply.captured && !recaptures.length && !reply.san.endsWith("#")) {
    result.consequence += " " + side(mv.color) + " has no immediate recapture on " + reply.to + ".";
  } else if (next && !board.isGameOver() && mv.afterLine[2]) {
    const follow = play(board, mv.afterLine[2]);
    if (follow && (follow.captured || board.isCheck())) {
      result.consequence += " After " + next.san + ", " + side(reply.color) + " can play " + follow.san + ".";
    }
  }

  if (mv.bestLine?.length && mv.bestSan && mv.bestSan !== mv.san) {
    result.alternative = compareReply(mv, reply, capturedMover, recaptures);
  }
  result.lesson = lessons[mv.motif?.kind] ||
    (reply.captured ? "Before playing " + mv.san + ", calculate the exchange on " + reply.to + "."
      : /[+#]/.test(reply.san) ? "Check whether your opponent has a forcing check like " + reply.san + "."
      : "Before choosing " + mv.san + ", plan how you would answer " + reply.san + ".");
  return result;
}

// Test the same reply against the recommended move. Only claim a new defense
// if the actual capture and recapture are both legal on the alternative board.
function compareReply(mv, reply, capturedMover, recaptures) {
  const better = new Chess(mv.fenBefore);
  const best = play(better, mv.bestLine[0]);
  if (!best) return "";
  const text = describeStep(better, best);
  if (better.isGameOver()) return text;
  if (capturedMover && best.from !== mv.from && better.get(mv.from)?.type === reply.captured) {
    return text + " The " + names[reply.captured] + " stays on " + mv.from +
      " instead of moving into the attack on " + reply.to + ".";
  }
  const response = play(better, mv.afterLine[0]);
  if (!response) {
    if (reply.piece === "k" && Math.abs(reply.to.charCodeAt(0) - reply.from.charCodeAt(0)) <= 1) {
      const guard = better.attackers(reply.to, mv.color)[0];
      if (guard) {
        return text + " The " + names[better.get(guard).type] + " on " + guard +
          " controls " + reply.to + ", so the king cannot move there.";
      }
    }
    return text + " " + side(reply.color) + " can no longer play " + reply.san + ".";
  }
  if (reply.san.endsWith("#") && !better.isCheckmate()) {
    const escape = better.moves()[0];
    if (escape) return text + " Now " + response.san + " can be answered with " + escape + ".";
  }
  if (reply.san.endsWith("+") && !better.isCheck()) {
    return text + " " + response.san + " would no longer give check.";
  }
  if (reply.captured && !response.captured) return text + " The capture on " + reply.to + " is gone.";
  if (reply.captured && !recaptures.length) {
    const take = better.moves({ verbose: true }).find(m => m.to === reply.to && m.captured);
    if (take && take.from === mv.from && best.to !== mv.from && best.from !== mv.from) {
      return text + " Keeping the " + names[take.piece] + " on " + take.from +
        " lets " + side(mv.color) + " answer " + response.san + " with " + take.san + ".";
    }
    if (take) return text + " Now " + response.san + " can be met by " + take.san + ".";
  }
  return text;
}
