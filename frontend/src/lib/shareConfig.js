// Encodes a configurator setup into a URL-safe string and back.
// Anything read from a URL is untrusted, so decode() checks every value and
// returns null when the configuration is malformed or out of range.

const MAX_PIECES = 60;
const MAX_POINTS = 64;
const MAX_WIDTH_UNITS = 40 / 12; // slider max: 40 in
const MAX_LENGTH_UNITS = 10 / 2; // slider max: 10 ft
const MIN_THICKNESS = 0.05; // 0.5 in
const MAX_THICKNESS = 2; // 20 in
const MAX_OFFSET = 20;
const TYPES = ['plank', 'log', 'custom'];
const VIEWS = ['studio', 'truck'];

const r = (n) => Math.round(n * 1000) / 1000;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

const toBase64Url = (text) =>
  btoa(unescape(encodeURIComponent(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (text) =>
  decodeURIComponent(escape(atob(text.replace(/-/g, '+').replace(/_/g, '/'))));

export function encodeConfig({ species, viewMode, planks }) {
  return toBase64Url(JSON.stringify({
    v: 1,
    w: species,
    m: viewMode,
    p: planks.map((p) => ({
      t: p.type,
      h: r(p.thickness),
      x: r(p.x),
      z: r(p.z),
      pts: p.points.flatMap((pt) => [r(pt.x), r(pt.y)]),
    })),
  }));
}

export function decodeConfig(encoded) {
  if (typeof encoded !== 'string' || !encoded || encoded.length > 20000) return null;
  let data;
  try {
    data = JSON.parse(fromBase64Url(encoded));
  } catch {
    return null;
  }
  if (!data || data.v !== 1 || !Array.isArray(data.p)) return null;
  if (data.p.length < 1 || data.p.length > MAX_PIECES) return null;
  if (typeof data.w !== 'string' || !/^[a-z0-9-]{1,50}$/.test(data.w)) return null;

  const planks = [];
  for (const piece of data.p) {
    if (!piece || !TYPES.includes(piece.t) || !Array.isArray(piece.pts)) return null;
    if (![piece.h, piece.x, piece.z].every(isNum) || !piece.pts.every(isNum)) return null;
    if (piece.pts.length % 2 !== 0) return null;
    const count = piece.pts.length / 2;
    if (count < 3 || count > MAX_POINTS) return null;

    const points = [];
    for (let i = 0; i < count; i++) points.push({ x: piece.pts[i * 2], y: piece.pts[i * 2 + 1] });
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const width = Math.max(...xs) - Math.min(...xs);
    const length = Math.max(...ys) - Math.min(...ys);
    if (!(width > 0) || !(length > 0)) return null;
    if (width > MAX_WIDTH_UNITS + 1e-6 || length > MAX_LENGTH_UNITS + 1e-6) return null;

    planks.push({
      id: `shared-${planks.length}`,
      type: piece.t,
      points,
      thickness: clamp(piece.h, MIN_THICKNESS, MAX_THICKNESS),
      x: clamp(piece.x, -MAX_OFFSET, MAX_OFFSET),
      z: clamp(piece.z, -MAX_OFFSET, MAX_OFFSET),
      rotation: [0, 0, 0],
      cutReadyAt: 0,
    });
  }

  return { species: data.w, viewMode: VIEWS.includes(data.m) ? data.m : 'studio', planks };
}
