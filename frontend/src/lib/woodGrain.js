// Draws a wood-grain pattern for a species on a canvas, so each species has
// its own look without shipping photo files. The pattern tiles in both
// directions and is the same every time for a given species.
import * as THREE from 'three';

const TEXTURE_SIZE = 512;
const SWATCH_SIZE = 96;
const DEFAULT_GRAIN = { dark: '#6f4e25', density: 24, contrast: 0.45, wave: 0.4, knots: 0 };

const hashString = (text) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

// Small seeded random generator (mulberry32).
const seededRandom = (seed) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function drawWoodGrain(ctx, size, species) {
  const grain = { ...DEFAULT_GRAIN, ...(species.grain || {}) };
  const rand = seededRandom(hashString(species.key || species.name || 'wood'));
  const TAU = Math.PI * 2;
  const scale = size / TEXTURE_SIZE;

  ctx.globalAlpha = 1;
  ctx.fillStyle = species.color || '#c19a6b';
  ctx.fillRect(0, 0, size, size);

  // Broad light and dark bands along the board.
  for (let i = 0; i < 10; i++) {
    const x = rand() * size;
    const width = size * (0.04 + rand() * 0.14);
    ctx.globalAlpha = (0.05 + rand() * 0.1) * grain.contrast * 2;
    ctx.fillStyle = rand() > 0.4 ? grain.dark : '#ffffff';
    [-size, 0, size].forEach((offset) => ctx.fillRect(x + offset, 0, width, size));
  }

  // Grain lines. Whole-number wave counts keep the pattern seamless.
  const lineCount = Math.round(grain.density * 2.5);
  ctx.strokeStyle = grain.dark;
  for (let i = 0; i < lineCount; i++) {
    const x0 = rand() * size;
    const amp = grain.wave * size * 0.02 * (0.3 + rand());
    const waves = 1 + Math.floor(rand() * 3);
    const phase = rand() * TAU;
    const phase2 = rand() * TAU;
    ctx.lineWidth = (0.5 + rand() * 1.8) * scale;
    ctx.globalAlpha = Math.min(1, grain.contrast * (0.15 + rand() * 0.5));
    [-size, 0, size].forEach((offset) => {
      ctx.beginPath();
      for (let y = 0; y <= size; y += Math.max(2, 8 * scale)) {
        const t = (y / size) * TAU;
        const x = x0 + offset + amp * Math.sin(waves * t + phase) + amp * 0.4 * Math.sin((waves + 2) * t + phase2);
        if (y === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });
  }

  // Fine pores.
  const pores = Math.round(500 * grain.contrast);
  ctx.lineWidth = Math.max(0.5, scale);
  for (let i = 0; i < pores; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.globalAlpha = 0.08 + rand() * 0.12;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + size * (0.01 + rand() * 0.03));
    ctx.stroke();
  }

  // Knots: dark centre with rings, kept away from the edges so tiles still match.
  for (let i = 0; i < (grain.knots || 0); i++) {
    const cx = size * (0.15 + rand() * 0.7);
    const cy = size * (0.15 + rand() * 0.7);
    const radius = size * (0.012 + rand() * 0.02);
    for (let ring = 6; ring >= 1; ring--) {
      ctx.globalAlpha = 0.12 + (6 - ring) * 0.06;
      ctx.lineWidth = Math.max(0.5, 1.5 * scale);
      ctx.beginPath();
      ctx.ellipse(cx, cy, radius * ring * 0.55, radius * ring, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = grain.dark;
    ctx.beginPath();
    ctx.ellipse(cx, cy, radius * 0.5, radius * 0.9, 0, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

const cacheKey = (species) => `${species.key}|${species.color}|${JSON.stringify(species.grain || {})}`;

const makeCanvas = (size, species) => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  drawWoodGrain(canvas.getContext('2d'), size, species);
  return canvas;
};

const textures = new Map();
const swatches = new Map();

/** One shared, cached texture per species (never cloned per plank). */
export function getWoodTexture(species) {
  const id = cacheKey(species);
  if (!textures.has(id)) {
    const texture = new THREE.CanvasTexture(makeCanvas(TEXTURE_SIZE, species));
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(0.5, 0.5);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    textures.set(id, texture);
  }
  return textures.get(id);
}

/** A small image (data URL) of the species' grain for swatches. */
export function getWoodSwatch(species) {
  if (typeof document === 'undefined') return '';
  const id = cacheKey(species);
  if (!swatches.has(id)) swatches.set(id, makeCanvas(SWATCH_SIZE, species).toDataURL('image/png'));
  return swatches.get(id);
}
