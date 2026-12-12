// Works out how many stock boards a list of parts needs.
// Parts are grouped by cross-section (width x thickness); each group is packed
// into boards of the chosen stock length, longest part first (first-fit
// decreasing). Every cut loses one saw kerf of length.

const key = (part) => `${part.widthIn}x${part.thicknessIn}`;

export function buildCutList(parts, { stockLengthFt = 8, kerfIn = 0.125 } = {}) {
  const stockIn = stockLengthFt * 12;
  const groups = new Map();
  const tooLong = [];

  parts.forEach((part) => {
    const lengthIn = part.lengthFt * 12;
    if (!(lengthIn > 0) || !(part.widthIn > 0) || !(part.thicknessIn > 0) || !(part.quantity > 0)) return;
    if (lengthIn > stockIn + 1e-9) {
      tooLong.push(part);
      return;
    }
    if (!groups.has(key(part))) {
      groups.set(key(part), { widthIn: part.widthIn, thicknessIn: part.thicknessIn, cuts: [] });
    }
    for (let i = 0; i < part.quantity; i++) {
      groups.get(key(part)).cuts.push({ name: part.name || 'Part', lengthIn });
    }
  });

  const result = [...groups.values()].map((group) => {
    const boards = [];
    [...group.cuts].sort((a, b) => b.lengthIn - a.lengthIn).forEach((cut) => {
      let board = boards.find((b) => b.remainingIn + 1e-9 >= cut.lengthIn);
      if (!board) {
        board = { cuts: [], remainingIn: stockIn };
        boards.push(board);
      }
      board.cuts.push(cut);
      board.remainingIn -= cut.lengthIn + kerfIn;
    });
    return {
      widthIn: group.widthIn,
      thicknessIn: group.thicknessIn,
      boards: boards.map((b) => ({ cuts: b.cuts, offcutIn: Math.max(0, b.remainingIn) })),
    };
  });

  return {
    stockLengthFt,
    groups: result,
    boardCount: result.reduce((sum, g) => sum + g.boards.length, 0),
    tooLong,
  };
}
