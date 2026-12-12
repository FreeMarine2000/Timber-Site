'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { getSpecies } from '@/lib/api';
import { useCurrency } from '@/Context/CurrencyContext';

// Shown until the server list loads, and if the server cannot be reached.
// Appearance only: prices always come from the server, so these have none.
const g = (dark, density, contrast, wave, knots) => ({ dark, density, contrast, wave, knots });
export const FALLBACK_SPECIES = [
  { key: 'pine', name: 'Yellow Pine', price: null, color: '#e8d08f', roughness: 0.9, grain: g('#b98a45', 14, 0.55, 0.6, 4) },
  { key: 'cedar', name: 'Western Red Cedar', price: null, color: '#b5653c', roughness: 0.85, grain: g('#7d3d20', 20, 0.5, 0.5, 5) },
  { key: 'ash', name: 'White Ash', price: null, color: '#dfcfa8', roughness: 0.7, grain: g('#9c8358', 18, 0.6, 0.3, 0) },
  { key: 'maple', name: 'Hard Maple', price: null, color: '#ecd9b4', roughness: 0.55, grain: g('#cfb383', 34, 0.2, 0.25, 0) },
  { key: 'oak', name: 'White Oak', price: null, color: '#d9c39a', roughness: 0.7, grain: g('#a58556', 38, 0.45, 0.35, 0) },
  { key: 'cherry', name: 'American Cherry', price: null, color: '#a8552f', roughness: 0.5, grain: g('#7a3519', 26, 0.3, 0.5, 1) },
  { key: 'mahogany', name: 'Genuine Mahogany', price: null, color: '#8a3b24', roughness: 0.5, grain: g('#5a2014', 40, 0.3, 0.2, 0) },
  { key: 'walnut', name: 'Black Walnut', price: null, color: '#5d4037', roughness: 0.6, grain: g('#2e1d17', 22, 0.5, 0.8, 1) },
  { key: 'rosewood', name: 'Indian Rosewood', price: null, color: '#4a2a2a', roughness: 0.45, grain: g('#1f0f12', 28, 0.65, 0.9, 0) },
  { key: 'teak', name: 'Burmese Teak', price: null, color: '#b08850', roughness: 0.8, grain: g('#6f4e25', 30, 0.5, 0.3, 0) },
];

const cache = new Map(); // currency -> request, shared by every component on the page

const loadSpecies = (currency) => {
  if (!cache.has(currency)) {
    const request = getSpecies(currency)
      .then((rows) => {
        const list = (rows || [])
          .map((row) => ({
            key: row.key,
            name: row.name,
            price: row.price_per_board_foot || null, // Money per board foot
            color: row.color,
            roughness: row.roughness,
            grain: row.grain || {},
          }))
          .filter((row) => row.key);
        if (list.length === 0) throw new Error('No species returned');
        return list;
      })
      .catch((error) => {
        cache.delete(currency); // try again on the next mount
        throw error;
      });
    cache.set(currency, request);
  }
  return cache.get(currency);
};

/**
 * The wood species on offer, with each price per board foot as Money in the
 * display currency. The built-in list (no prices) shows until the server answers.
 */
export function useSpecies() {
  const { currency, status } = useCurrency();
  const [loaded, setLoaded] = useState({ currency: null, list: null });
  useEffect(() => {
    if (status === 'loading') return undefined;
    let active = true;
    loadSpecies(currency)
      .then((list) => { if (active) setLoaded({ currency, list }); })
      .catch((error) => console.error('Could not load wood species; showing them without prices:', error));
    return () => { active = false; };
  }, [currency, status]);
  return loaded.currency === currency && loaded.list ? loaded.list : FALLBACK_SPECIES;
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
