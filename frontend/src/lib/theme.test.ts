import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, currentTheme, setTheme } from './theme';

const systemDark = (dark: boolean) =>
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: dark && q.includes('dark') }) as MediaQueryList);

describe('theme', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('follows the system preference by default', () => {
    systemDark(true);
    applyTheme();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('remembers an explicit choice over the system preference', () => {
    systemDark(true);
    setTheme('light');
    expect(currentTheme()).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});
