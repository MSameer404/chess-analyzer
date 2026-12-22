// 8×8 grid (rank 8 first) -> the board field of a FEN, then a default rest so it parses.
export function gridToFen(grid, stm = "w") {
  const board = grid.map((row) => {
    let s = "", run = 0;
    for (const cell of row) {
      if (!cell) run++;
      else { if (run) { s += run; run = 0; } s += cell; }
    }
    if (run) s += run;
    return s;
  }).join("/");
  return board + " " + stm + " " + inferCastling(grid) + " - 0 1";
}

// Castling rights are not visible in a still image, so infer the only sane default:
// a side keeps a right only if its king and the matching rook sit on their home squares.
function inferCastling(grid) {
  const at = (r, c) => grid[r] && grid[r][c];
  let s = "";
  if (at(7, 4) === "K") { if (at(7, 7) === "R") s += "K"; if (at(7, 0) === "R") s += "Q"; }
  if (at(0, 4) === "k") { if (at(0, 7) === "r") s += "k"; if (at(0, 0) === "r") s += "q"; }
  return s || "-";
}
