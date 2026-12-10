import { useState } from 'react';
import { currentTheme, setTheme } from '../../lib/theme';

/** FE-UI-02: light/dark switch; the choice is remembered, the system preference applies until then. */
export function ThemeToggle() {
  const [dark, setDark] = useState(() => currentTheme() === 'dark');

  function toggle() {
    setTheme(dark ? 'light' : 'dark');
    setDark(!dark);
  }

  return (
    <button type="button" className="btn btn--quiet theme-toggle" aria-label="Mode sombre" aria-pressed={dark} onClick={toggle}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />
      </svg>
    </button>
  );
}
