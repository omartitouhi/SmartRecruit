import { storage } from './storage';

export type Theme = 'light' | 'dark';

const KEY = 'smartrecruit.theme';

function systemTheme(): Theme {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** The user's stored choice wins; without one the system preference applies. */
export function currentTheme(): Theme {
  const stored = storage.get(KEY);
  return stored === 'dark' || stored === 'light' ? stored : systemTheme();
}

export function applyTheme(theme: Theme = currentTheme()) {
  document.documentElement.dataset.theme = theme;
}

export function setTheme(theme: Theme) {
  storage.set(KEY, theme);
  applyTheme(theme);
}
