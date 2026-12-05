'use client';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';

const ThemeContext = createContext({ theme: 'tech-red', toggle: () => {} });
export const THEMES = [
  { id: 'tech-red', name: 'Ember', description: 'Dark · coral', colors: ['#141416', '#ff5c43'] },
  { id: 'slate', name: 'Warm light', description: 'Light · coral', colors: ['#f4efe9', '#e94d35'] },
  { id: 'rose', name: 'Rose', description: 'Light · pink', colors: ['#f9edf2', '#ad356f'] },
  { id: 'rose-dark', name: 'Rose after dark', description: 'Dark · pink', colors: ['#24151e', '#cf6999'] },
  { id: 'ocean', name: 'Ocean', description: 'Dark · blue', colors: ['#111d2b', '#4299e1'] },
  { id: 'forest', name: 'Forest', description: 'Dark · green', colors: ['#12221c', '#289963'] },
  { id: 'plum', name: 'Plum', description: 'Dark · violet', colors: ['#201928', '#a371d5'] },
];

export function ThemeProvider({ children, defaultTheme = 'tech-red' }) {
  const [theme, setTheme] = useState(defaultTheme);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let saved;
    try { saved = localStorage.getItem('bn_theme'); } catch {}
    const next = THEMES.some((option) => option.id === saved) ? saved : defaultTheme;
    setTheme(next);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', next);
    }
    setReady(true);
  }, [defaultTheme]);

  useEffect(() => {
    if (ready && typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
      try { localStorage.setItem('bn_theme', theme); } catch {}
    }
  }, [theme, ready]);

  const value = useMemo(() => ({
    theme,
    toggle: () => setTheme((t) => THEMES[(THEMES.findIndex((option) => option.id === t) + 1) % THEMES.length].id),
    setTheme,
  }), [theme]);

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

