'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const CartContext = createContext();
const STORAGE_KEY = 'timberCart';

const makeLineId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2);

// Carts saved before line ids existed are whole product objects.
const normalizeLine = (item) => {
  if (!item || typeof item !== 'object') return null;
  const quantity = Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : 1;
  if (item.kind === 'custom') {
    if (!item.custom || !Array.isArray(item.custom.pieces)) return null;
    return { ...item, lineId: item.lineId || makeLineId(), quantity };
  }
  const productId = item.productId ?? item.id;
  if (!Number.isInteger(productId)) return null;
  return {
    lineId: item.lineId || `product-${productId}`,
    kind: 'product',
    productId,
    name: item.name,
    wood_type: item.wood_type,
    unit: item.unit,
    price: item.price, // last known USD price, for display only
    quantity,
  };
};

/** The cart line as the server accepts it. Prices are never sent. */
export const toOrderItem = (line) =>
  line.kind === 'custom'
    ? { kind: 'custom', quantity: line.quantity, ...line.custom }
    : { kind: 'product', product_id: line.productId, quantity: line.quantity };

export function CartProvider({ children }) {
  const [cart, setCart] = useState([]);
  // Nothing is written back until the saved cart has been read, otherwise the
  // empty starting cart would overwrite it (this used to wipe the cart).
  const [loaded, setLoaded] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);

  useEffect(() => {
    let saved = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      if (Array.isArray(parsed)) saved = parsed.map(normalizeLine).filter(Boolean);
    } catch (error) {
      console.error('Error reading saved cart:', error);
    }
    setCart(saved); // eslint-disable-line react-hooks/set-state-in-effect -- reading browser storage after mount
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Storage full or blocked: the cart still works for this visit.
    }
  }, [cart, loaded]);

  // Keep several open tabs in step.
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key !== STORAGE_KEY) return;
      try {
        const parsed = JSON.parse(event.newValue || '[]');
        if (Array.isArray(parsed)) setCart(parsed.map(normalizeLine).filter(Boolean));
      } catch {
        // ignore malformed values from other tabs
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const addToCart = useCallback((product, quantity = 1) => {
    const line = normalizeLine({ ...product, quantity });
    if (!line) return;
    setCart((prev) => {
      if (prev.some((item) => item.lineId === line.lineId)) {
        return prev.map((item) =>
          item.lineId === line.lineId ? { ...item, ...line, quantity: item.quantity + quantity } : item
        );
      }
      return [...prev, line];
    });
    setIsCartOpen(true);
  }, []);

  /** Add a made-to-order item. `custom` is the order payload (species, pieces...). */
  const addCustomToCart = useCallback(({ name, summary, estimate, custom }, quantity = 1) => {
    const line = { lineId: makeLineId(), kind: 'custom', name, summary, estimate, custom, quantity };
    setCart((prev) => [...prev, line]);
    setIsCartOpen(true);
    return line.lineId;
  }, []);

  const removeFromCart = useCallback((lineId) => {
    setCart((prev) => prev.filter((item) => item.lineId !== lineId));
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const updateQuantity = useCallback((lineId, newQty) => {
    if (!Number.isInteger(newQty) || newQty < 1 || newQty > 999) return;
    setCart((prev) => prev.map((item) => (item.lineId === lineId ? { ...item, quantity: newQty } : item)));
  }, []);

  const value = useMemo(() => {
    const unitEstimate = (item) => Number(item.kind === 'custom' ? item.estimate : item.price) || 0;
    return {
      cart,
      loaded,
      addToCart,
      addCustomToCart,
      removeFromCart,
      updateQuantity,
      clearCart,
      // USD estimate from last known prices; the server quote is authoritative.
      cartTotal: cart.reduce((total, item) => total + unitEstimate(item) * item.quantity, 0),
      cartCount: cart.reduce((total, item) => total + item.quantity, 0),
      isCartOpen,
      setIsCartOpen,
    };
  }, [cart, loaded, addToCart, addCustomToCart, removeFromCart, updateQuantity, clearCart, isCartOpen]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export const useCart = () => useContext(CartContext);
