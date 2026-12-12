// Board-foot maths shared by the configurator, the calculator and the cart.
// These mirror backend/products/pricing.py. They drive the live display only:
// the server re-prices every order from its own rates.

// The 3D scene uses a different scale per axis (see LogConfigurator).
export const FT_PER_UNIT_LENGTH = 2;
export const IN_PER_UNIT_WIDTH = 12;
export const IN_PER_UNIT_THICKNESS = 10;

export const TAX_RATE = 0.07;
export const SHIPPING_FLAT_USD = 18;

const round = (value, places) => {
  const f = 10 ** places;
  return Math.round((value + Number.EPSILON) * f) / f;
};
export const roundBoardFeet = (value) => round(value, 3);
export const roundMoney = (value) => round(value, 2);

export const boardFeetRect = (lengthFt, widthIn, thicknessIn) =>
  (Number(lengthFt) * Number(widthIn) * Number(thicknessIn)) / 12;

export const boardFeetLog = (lengthFt, diameterIn) => {
  const radius = Number(diameterIn) / 2;
  return (Math.PI * radius * radius * Number(lengthFt) * 12) / 144;
};

export const polygonSignedArea = (points) => {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    area += p1.x * p2.y - p2.x * p1.y;
  }
  return area / 2;
};

export const polygonArea = (points) => Math.abs(polygonSignedArea(points));

export const getBounds = (points) => {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  points.forEach((p) => {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  });
  return { w: maxX - minX, d: maxY - minY, minX, maxX, minY, maxY };
};

/** Board feet of a flat piece whose outline is [[xIn, yIn], ...]. */
export const boardFeetPolygon = (pointsIn, thicknessIn) =>
  (polygonArea(pointsIn.map(([x, y]) => ({ x, y }))) * Number(thicknessIn)) / 144;

/** A slab cut lengthwise from a round log (see the server's board_feet_log_piece). */
export const boardFeetLogPiece = (pointsIn, diameterIn) => (boardFeetPolygon(pointsIn, diameterIn) * Math.PI) / 4;

/** Board feet of one order piece (the shape the server accepts). */
export const pieceBoardFeet = (piece) => {
  const quantity = piece.quantity || 1;
  if (piece.shape === 'log') return boardFeetLog(piece.length_ft, piece.diameter_in) * quantity;
  if (piece.shape === 'polygon') return boardFeetPolygon(piece.points, piece.thickness_in) * quantity;
  if (piece.shape === 'log_piece') return boardFeetLogPiece(piece.points, piece.diameter_in) * quantity;
  return boardFeetRect(piece.length_ft, piece.width_in, piece.thickness_in) * quantity;
};

/** Total board feet of a custom item, including its waste allowance. */
export const piecesBoardFeet = (pieces, wastePercent = 0) =>
  roundBoardFeet(pieces.reduce((sum, p) => sum + pieceBoardFeet(p), 0) * (1 + (Number(wastePercent) || 0) / 100));

export const priceForBoardFeet = (boardFeet, ratePerBoardFoot) =>
  roundMoney(boardFeet * Number(ratePerBoardFoot));

/** Real-world size of a configurator piece. */
export const plankDimensions = (plank) => {
  const bounds = getBounds(plank.points);
  return {
    lengthFt: bounds.d * FT_PER_UNIT_LENGTH,
    widthIn: plank.type === 'log' ? plank.thickness * IN_PER_UNIT_THICKNESS : bounds.w * IN_PER_UNIT_WIDTH,
    thicknessIn: plank.thickness * IN_PER_UNIT_THICKNESS,
  };
};

/** Convert a configurator piece into an order piece in real units. */
export const plankToPiece = (plank) => {
  const { lengthFt, thicknessIn } = plankDimensions(plank);
  if (plank.type === 'log') {
    return { shape: 'log', length_ft: round(lengthFt, 3), diameter_in: round(thicknessIn, 3) };
  }
  const points = plank.points.map((p) => [
    round(p.x * IN_PER_UNIT_WIDTH, 3),
    round(p.y * FT_PER_UNIT_LENGTH * 12, 3),
  ]);
  // 'custom' pieces are slabs sawn from a round log.
  if (plank.type === 'custom') return { shape: 'log_piece', diameter_in: round(thicknessIn, 3), points };
  return { shape: 'polygon', thickness_in: round(thicknessIn, 3), points };
};

export const plankBoardFeet = (plank) => pieceBoardFeet(plankToPiece(plank));
