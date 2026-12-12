import { describe, expect, it } from 'vitest';
import { buildCutList } from '@/lib/cutList';

describe('buildCutList', () => {
  it('packs parts longest first and allows for the kerf', () => {
    const result = buildCutList(
      [{ name: 'Leg', quantity: 4, lengthFt: 2.5, widthIn: 3.5, thicknessIn: 3.5 }],
      { stockLengthFt: 8, kerfIn: 0.125 },
    );
    // 30" legs: three fit in 96" (3 x 30 + 2 kerfs), the fourth needs a new board.
    expect(result.boardCount).toBe(2);
    expect(result.groups[0].boards[0].cuts).toHaveLength(3);
  });

  it('keeps different cross-sections on separate boards', () => {
    const result = buildCutList([
      { name: 'A', quantity: 1, lengthFt: 2, widthIn: 3.5, thicknessIn: 1.5 },
      { name: 'B', quantity: 1, lengthFt: 2, widthIn: 5.5, thicknessIn: 1.5 },
    ]);
    expect(result.groups).toHaveLength(2);
    expect(result.boardCount).toBe(2);
  });

  it('reports parts longer than the stock length', () => {
    const result = buildCutList([{ name: 'Beam', quantity: 1, lengthFt: 10, widthIn: 5.5, thicknessIn: 1.5 }], { stockLengthFt: 8 });
    expect(result.boardCount).toBe(0);
    expect(result.tooLong.map((p) => p.name)).toEqual(['Beam']);
  });

  it('fills gaps left on earlier boards', () => {
    const result = buildCutList([
      { name: 'Long', quantity: 2, lengthFt: 6, widthIn: 4, thicknessIn: 1 },
      { name: 'Short', quantity: 2, lengthFt: 1.5, widthIn: 4, thicknessIn: 1 },
    ], { stockLengthFt: 8, kerfIn: 0 });
    expect(result.boardCount).toBe(2);
  });
});
