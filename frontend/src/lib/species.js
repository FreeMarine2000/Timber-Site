'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { getSpecies } from '@/lib/api';

// Used until the server list loads, and if the server cannot be reached.
// The server's rates always win; these mirror its seeded placeholder rates.
const g = (dark, density, contrast, wave, knots) => ({ dark, density, contrast, wave, knots });
export const FALLBACK_SPECIES = [
  { key: 'pine', name: 'Yellow Pine', rate: 6, color: '#e8d08f', roughness: 0.9, grain: g('#b98a45', 14, 0.55, 0.6, 4) },
  { key: 'cedar', name: 'Western Red Cedar', rate: 7.5, color: '#b5653c', roughness: 0.85, grain: g('#7d3d20', 20, 0.5, 0.5, 5) },
  { key: 'ash', name: 'White Ash', rate: 8.5, color: '#dfcfa8', roughness: 0.7, grain: g('#9c8358', 18, 0.6, 0.3, 0) },
  { key: 'maple', name: 'Hard Maple', rate: 9, color: '#ecd9b4', roughness: 0.55, grain: g('#cfb383', 34, 0.2, 0.25, 0) },
  { key: 'oak', name: 'White Oak', rate: 10.8, color: '#d9c39a', roughness: 0.7, grain: g('#a58556', 38, 0.45, 0.35, 0) },
  { key: 'cherry', name: 'American Cherry', rate: 12, color: '#a8552f', roughness: 0.5, grain: g('#7a3519', 26, 0.3, 0.5, 1) },
  { key: 'mahogany', name: 'Genuine Mahogany', rate: 14, color: '#8a3b24', roughness: 0.5, grain: g('#5a2014', 40, 0.3, 0.2, 0) },
  { key: 'walnut', name: 'Black Walnut', rate: 15, color: '#5d4037', roughness: 0.6, grain: g('#2e1d17', 22, 0.5, 0.8, 1) },
  { key: 'rosewood', name: 'Indian Rosewood', rate: 16.5, color: '#4a2a2a', roughness: 0.45, grain: g('#1f0f12', 28, 0.65, 0.9, 0) },
  { key: 'teak', name: 'Burmese Teak', rate: 18, color: '#b08850', roughness: 0.8, grain: g('#6f4e25', 30, 0.5, 0.3, 0) },
];

let cached = null; // one request per page load, shared by every component

const loadSpecies = () => {
  if (!cached) {
    cached = getSpecies()
      .then((rows) => {
        const list = (rows || [])
          .map((row) => ({
            key: row.key,
            name: row.name,
            rate: Number(row.price_per_board_foot),
            color: row.color,
            roughness: row.roughness,
            grain: row.grain || {},
          }))
          .filter((row) => row.key && row.rate > 0);
        if (list.length === 0) throw new Error('No species returned');
        return list;
      })
      .catch((error) => {
        cached = null; // try again on the next mount
        throw error;
      });
  }
  return cached;
};

/** The wood species on offer: the built-in list first, then the server's. */
export function useSpecies() {
  const [species, setSpecies] = useState(FALLBACK_SPECIES);
  useEffect(() => {
    let active = true;
    loadSpecies()
      .then((list) => { if (active) setSpecies(list); })
      .catch((error) => console.error('Could not load wood species; using built-in list:', error));
    return () => { active = false; };
  }, []);
  return species;
}

const noSubscribe = () => () => {};
/**
 * False during server rendering and hydration, true afterwards. Swatches are
 * drawn on a canvas in the browser, so they must wait until this is true or
 * the server HTML and the first browser render would differ.
 */
export function useCanDraw() {
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}
