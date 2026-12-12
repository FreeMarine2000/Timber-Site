import { describe, expect, it } from 'vitest';
import { decodeConfig, encodeConfig } from '@/lib/shareConfig';

const plank = (overrides = {}) => ({
  id: 'a', type: 'plank', thickness: 0.2, x: 0.5, z: -1, rotation: [0, 0, 0], cutReadyAt: 0,
  points: [{ x: -1, y: -2 }, { x: 1, y: -2 }, { x: 1, y: 2 }, { x: -1, y: 2 }],
  ...overrides,
});

const raw = (data) => btoa(JSON.stringify(data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('share links', () => {
  it('round-trips a design', () => {
    const encoded = encodeConfig({ species: 'oak', viewMode: 'truck', planks: [plank(), plank({ type: 'log', thickness: 1 })] });
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    const decoded = decodeConfig(encoded);
    expect(decoded.species).toBe('oak');
    expect(decoded.viewMode).toBe('truck');
    expect(decoded.planks).toHaveLength(2);
    expect(decoded.planks[0].points).toEqual(plank().points);
    expect(decoded.planks[1].type).toBe('log');
  });

  it('rejects broken or hostile input', () => {
    expect(decodeConfig('')).toBeNull();
    expect(decodeConfig('not-base64!!')).toBeNull();
    expect(decodeConfig(raw({ v: 2, w: 'oak', p: [] }))).toBeNull();
    expect(decodeConfig(raw({ v: 1, w: '<script>', p: [{ t: 'plank', h: 0.2, x: 0, z: 0, pts: [0, 0, 1, 0, 1, 1] }] }))).toBeNull();
    expect(decodeConfig(raw({ v: 1, w: 'oak', p: [{ t: 'plank', h: 0.2, x: 0, z: 0, pts: [0, 0, 1, 0] }] }))).toBeNull();
    expect(decodeConfig(raw({ v: 1, w: 'oak', p: [{ t: 'plank', h: 0.2, x: 0, z: 0, pts: [0, 0, 100, 0, 100, 1] }] }))).toBeNull();
    expect(decodeConfig(raw({ v: 1, w: 'oak', p: [{ t: 'plank', h: 'x', x: 0, z: 0, pts: [0, 0, 1, 0, 1, 1] }] }))).toBeNull();
    expect(decodeConfig(raw({ v: 1, w: 'oak', p: new Array(61).fill({ t: 'plank', h: 0.2, x: 0, z: 0, pts: [0, 0, 1, 0, 1, 1] }) }))).toBeNull();
  });

  it('clamps thickness and position into range', () => {
    const decoded = decodeConfig(raw({ v: 1, w: 'oak', m: 'space', p: [{ t: 'plank', h: 99, x: 500, z: -500, pts: [0, 0, 1, 0, 1, 1] }] }));
    expect(decoded.viewMode).toBe('studio');
    expect(decoded.planks[0].thickness).toBe(2);
    expect(decoded.planks[0].x).toBe(20);
    expect(decoded.planks[0].z).toBe(-20);
  });
});
