import { moveLesson } from "./lessons.js?v=40";
import { Chess } from "../vendor/chess.js?v=36";
import { renderBoard } from "./board.js?v=36";

const sideName = { w: "White", b: "Black" };

export function setupRetry() {
  const get = id => document.getElementById("retry" + id);
  const dialog = get(""), board = get("Board"), side = get("Side");
  const message = get("Message"), promo = get("Promo"), next = get("Next");
  let eligible, queue, index, solved, item, chess, selected, pending, press, answered;

  function draw() {
    const targets = selected ? chess.moves({ square: selected, verbose: true }).map(m => m.to) : [];
    renderBoard(board, chess.fen(), {
      flip: item.color === "b", selected, targets,
      lastMove: answered ? { from: item.bestFrom, to: item.bestTo } : null,
    });
  }

  function resetInput() {
    selected = pending = press = null;
    promo.classList.add("hidden");
  }

  function showPosition() {
    item = queue[index];
    chess = new Chess(item.fenBefore);
    resetInput();
    answered = false;
    get("Meter").max = queue.length;
    get("Meter").value = index;
    message.classList.remove("solved");
    get("Progress").textContent = (index + 1) + " / " + queue.length + " · Move " +
      item.moveNo + " · " + sideName[item.color] + " to play";
    message.textContent = "Find Stockfish’s top move from this review.";
    get("Hint").classList.remove("hidden");
    get("Reveal").classList.remove("hidden");
    next.classList.add("hidden");
    dialog.scrollTop = 0;
    draw();
  }

  function finish(correct) {
    resetInput();
    answered = true;
    if (correct) solved++;
    get("Meter").value = index + 1;
    message.classList.toggle("solved", correct);
    const best = chess.move({ from: item.bestFrom, to: item.bestTo, promotion: item.bestPromo || undefined });
    draw();
    const detail = moveLesson(item);
    message.textContent = (correct ? "Correct! " : "Answer revealed. ") + best.san +
      " was best. The game continued with " + item.san + ". " + (item.motif?.text || detail?.consequence || "") + (detail ? " " + detail.lesson : "");
    get("Hint").classList.add("hidden");
    get("Reveal").classList.add("hidden");
    next.classList.remove("hidden");
    next.textContent = index + 1 === queue.length ? "Finish · " + solved + " of " + queue.length + " solved" : "Next position";
    next.focus();
  }

  function attempt(move) {
    if (move.from === item.bestFrom && move.to === item.bestTo &&
        (move.promotion || null) === (item.bestPromo || null)) {
      finish(true);
      return;
    }
    resetInput();
    message.textContent = move.san + " is legal. Stockfish chose another move. Try again.";
    draw();
  }

  function choose(square) {
    if (answered || !square) return;
    const from = selected;
    resetInput();
    if (chess.get(square)?.color === item.color) {
      selected = square === from ? null : square;
    } else if (from) {
      const moves = chess.moves({ square: from, verbose: true }).filter(m => m.to === square);
      if (moves.length === 1) return attempt(moves[0]);
      if (moves.length) {
        pending = moves;
        selected = from;
        promo.classList.remove("hidden");
        message.textContent = "Choose a promotion piece.";
      } else {
        message.textContent = "That move is illegal. Try again.";
      }
    }
    draw();
  }

  // Capture on the board so dragging across rebuilt squares works on touch too.
  board.onpointerdown = e => {
    if (answered || !e.isPrimary || e.button !== 0) return;
    const square = e.target.closest(".sq")?.dataset.sq;
    if (!square) return;
    board.setPointerCapture(e.pointerId);
    const piece = chess.get(square)?.color === item.color ? e.target.closest(".sq").querySelector(".pc") : null;
    press = { id: e.pointerId, square, piece, x: e.clientX, y: e.clientY };
  };
  board.onpointermove = e => {
    if (press?.id !== e.pointerId || !press.piece) return;
    press.piece.classList.add("dragging");
    press.piece.style.transform = "translate(" + (e.clientX - press.x) + "px," + (e.clientY - press.y) + "px)";
  };
  board.onpointercancel = () => { press = null; draw(); };
  board.onpointerup = e => {
    if (press?.id !== e.pointerId) return;
    const from = press.square;
    press = null;
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest(".sq");
    if (!target || !board.contains(target)) return draw();
    if (from !== target.dataset.sq && chess.get(from)?.color === item.color) selected = from;
    choose(target.dataset.sq);
  };
  promo.onclick = e => {
    const move = pending?.find(m => m.promotion === e.target.value);
    if (move) attempt(move);
  };
  get("Hint").onclick = () => {
    resetInput();
    selected = item.bestFrom;
    message.textContent = "Try moving the piece on " + selected + ".";
    draw();
  };
  get("Reveal").onclick = () => finish(false);
  get("Exit").onclick = () => dialog.close();
  next.onclick = () => {
    if (++index === queue.length) dialog.close();
    else showPosition();
  };
  dialog.onclose = () => board.replaceChildren();
  get("Start").onclick = () => {
    queue = eligible.filter(m => side.value === "both" || m.color === side.value);
    index = solved = 0;
    showPosition();
    dialog.showModal();
  };

  return (moves, flipped) => {
    if (dialog.open) dialog.close();
    eligible = moves.filter(m => ["mistake", "blunder"].includes(m.cls) && m.bestFrom && m.bestTo);
    get("Tools").classList.toggle("hidden", !eligible.length);
    side.replaceChildren();
    for (const color of ["w", "b", "both"]) {
      const count = eligible.filter(m => color === "both" || m.color === color).length;
      if (!count || (color === "both" && side.length < 2)) continue;
      side.add(new Option((sideName[color] || "Both") + " (" + count + ")", color));
      if (color === (flipped ? "b" : "w")) side.value = color;
    }
  };
}
