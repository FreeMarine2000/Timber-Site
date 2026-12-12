import { describe, expect, it } from 'vitest';
import {
  boardFeetLog,
  boardFeetLogPiece,
  boardFeetPolygon,
  boardFeetRect,
  piecesBoardFeet,
  plankBoardFeet,
  plankToPiece,
  priceForBoardFeet,
} from '@/lib/pricing';

// Expected numbers match backend/products/tests.py, so client and server agree.
describe('board feet', () => {
  it('rectangular board', () => {
    expect(boardFeetRect(8, 6, 1)).toBe(4);
  });

  it('polygon matches the same rectangle', () => {
    expect(boardFeetPolygon([[0, 0], [6, 0], [6, 96], [0, 96]], 1)).toBeCloseTo(4, 10);
  });

  it('log is a cylinder, and an uncut log slab equals it', () => {
    expect(boardFeetLog(4, 12)).toBeCloseTo(37.699, 3);
    expect(boardFeetLogPiece([[0, 0], [12, 0], [12, 48], [0, 48]], 12)).toBeCloseTo(boardFeetLog(4, 12), 10);
  });

  it('applies quantity and waste like the server', () => {
    const pieces = [{ shape: 'rect', length_ft: 8, width_in: 6, thickness_in: 1, quantity: 3 }];
    expect(piecesBoardFeet(pieces)).toBe(12);
    expect(piecesBoardFeet([{ shape: 'rect', length_ft: 10, width_in: 12, thickness_in: 1 }], 10)).toBe(11);
    expect(priceForBoardFeet(12, 15)).toBe(180);
  });
});

describe('configurator pieces', () => {
  // Default master plank: 8 ft x 24 in x 2 in = 32 board feet.
  const master = { points: [{ x: -1, y: -2 }, { x: 1, y: -2 }, { x: 1, y: 2 }, { x: -1, y: 2 }], thickness: 0.2, type: 'plank' };

  it('converts scene units to real sizes', () => {
    expect(plankBoardFeet(master)).toBeCloseTo(32, 10);
    expect(plankToPiece(master)).toEqual({
      shape: 'polygon',
      thickness_in: 2,
      points: [[-12, -48], [12, -48], [12, 48], [-12, 48]],
    });
  });

  it('cutting a plank keeps the same board feet', () => {
    const halfA = { ...master, points: [{ x: -1, y: -2 }, { x: 1, y: -2 }, { x: 1, y: 0.5 }, { x: -1, y: -0.5 }] };
    const halfB = { ...master, points: [{ x: -1, y: -0.5 }, { x: 1, y: 0.5 }, { x: 1, y: 2 }, { x: -1, y: 2 }] };
    expect(plankBoardFeet(halfA) + plankBoardFeet(halfB)).toBeCloseTo(plankBoardFeet(master), 10);
  });

  it('a log and its uncut slab have the same board feet', () => {
    const halfW = (1.0 * 10) / 12 / 2;
    const log = { points: [{ x: -halfW, y: -2 }, { x: halfW, y: -2 }, { x: halfW, y: 2 }, { x: -halfW, y: 2 }], thickness: 1.0, type: 'log' };
    expect(plankBoardFeet({ ...log, type: 'custom' })).toBeCloseTo(plankBoardFeet(log), 3);
  });
});
