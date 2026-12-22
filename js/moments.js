// Loss is measured in percentage points from the mover's perspective. The
// review already accounts for mate scores and diminishing returns in won games.
export function criticalMoments(moves, side = "both") {
  return moves.map((move, i) => ({ move, ply: i + 1 }))
    .filter(({ move: m }) => (side === "both" || side === m.color) &&
      m.showBetter && m.loss >= 5 && m.bestSan && m.bestSan !== m.san)
    .sort((a, b) => b.move.loss - a.move.loss || a.ply - b.ply)
    .slice(0, 5);
}

const motifs = {
  "allowed-mate": "Allowed forced mate",
  "missed-mate": "Missed forced mate",
  "hung-piece": "Left a piece hanging",
  "losing-exchange": "Lost material",
  "missed-material": "Missed a capture",
  fork: "Allowed a fork",
};

export function momentLabel(m) {
  if (motifs[m.motif?.kind]) return motifs[m.motif.kind];
  const sign = m.color === "w" ? 1 : -1;
  const before = m.bestCpWhite * sign, after = m.cpWhite * sign;
  if (before >= 100 && after <= -100) return "Advantage changed sides";
  if (before >= 100 && after < 100) return "Lost the advantage";
  if (before > -100 && after <= -100) return "Fell behind";
  if (after >= 100) return "Advantage narrowed";
  if (before <= -100) return "Fell further behind";
  return "Lost ground";

}
