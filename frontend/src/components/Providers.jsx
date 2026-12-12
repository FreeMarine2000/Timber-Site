'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { CartProvider } from '@/Context/CartContext';
import { CurrencyProvider } from '@/Context/CurrencyContext';
import { AuthProvider } from '@/Context/AuthContext';

const ThemeContext = createContext();

export function Providers({ children }) {
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    let stored = null;
    try {
      stored = localStorage.getItem('theme');
    } catch {
      // storage blocked: follow the system setting
    }
    const isDark = stored === 'dark' || (stored === null && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', isDark);
    setDarkMode(isDark); // eslint-disable-line react-hooks/set-state-in-effect -- reading browser settings after mount
  }, []);

  const toggleTheme = () => {
    const newMode = !darkMode;
    setDarkMode(newMode);
    try {
      localStorage.setItem('theme', newMode ? 'dark' : 'light');
    } catch {
      // not remembered, still applied
    }
    document.documentElement.classList.toggle('dark', newMode);
  };

  return (
    <ThemeContext.Provider value={{ darkMode, toggleTheme }}>
      <AuthProvider>
        <CurrencyProvider>
          <CartProvider>{children}</CartProvider>
        </CurrencyProvider>
      </AuthProvider>
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
