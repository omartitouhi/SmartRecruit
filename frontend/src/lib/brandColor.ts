import type { CSSProperties } from 'react';

type Rgb = [number, number, number];

const HEX = /^#[0-9a-f]{6}$/i;
export const isHexColor = (color: string) => HEX.test(color);

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];
/** Fonds les moins favorables sous un texte d'accent : verre sur fond coloré, thème clair puis sombre. */
export const LIGHT_SURFACE = '#e9ebf5';
export const DARK_SURFACE = '#33333f';
/** WCAG AA pour un texte courant. */
export const AA = 4.5;
/** Part de la couleur dans les fonds teintés (`--accent-soft`). */
const SOFT = { light: 0.12, dark: 0.22 };

const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb) => `#${rgb.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
const mix = (from: Rgb, to: Rgb, share: number) => from.map((n, i) => n + (to[i] - n) * share) as Rgb;

function luminance(rgb: Rgb) {
  const [r, g, b] = rgb.map((n) => {
    const c = n / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const ratio = (a: Rgb, b: Rgb) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

/** Rapport de contraste WCAG entre deux couleurs `#rrggbb`, de 1 à 21. */
export const contrast = (a: string, b: string) => ratio(toRgb(a), toRgb(b));

/** La couleur la plus proche de `color`, en allant vers `towards`, qui se lit sur (ou sous) `against`. */
function readable(color: Rgb, against: Rgb, towards: Rgb) {
  for (let share = 0; share < 1; share += 0.02) {
    const candidate = toRgb(toHex(mix(color, towards, share)));
    if (ratio(candidate, against) >= AA) return candidate;
  }
  return towards;
}

/**
 * FE-COMP-11 — couleur de marque utilisable partout : `fill` porte un texte blanc, `inkLight` et `inkDark` se lisent
 * sur les surfaces des deux thèmes, teintées ou non. Une couleur déjà lisible reste telle quelle.
 */
export function accessibleBrand(hex: string) {
  const color = toRgb(hex);
  const tinted = (surface: string, share: number) => mix(toRgb(surface), color, share);
  const fill = readable(color, WHITE, BLACK);
  return {
    fill: toHex(fill),
    fillHover: toHex(mix(fill, BLACK, 0.14)),
    inkLight: toHex(readable(readable(color, toRgb(LIGHT_SURFACE), BLACK), tinted(LIGHT_SURFACE, SOFT.light), BLACK)),
    inkDark: toHex(readable(readable(color, toRgb(DARK_SURFACE), WHITE), tinted(DARK_SURFACE, SOFT.dark), WHITE)),
  };
}

/** Attributs du conteneur dont les accents prennent la couleur de l'entreprise (voir `.branded` dans company.css). */
export function brandProps(color: string | null | undefined): { className: string; style?: CSSProperties } {
  if (!color || !isHexColor(color)) return { className: '' };
  const brand = accessibleBrand(color);
  return {
    className: ' branded',
    style: {
      '--brand': color,
      '--brand-fill': brand.fill,
      '--brand-fill-hover': brand.fillHover,
      '--brand-ink-light': brand.inkLight,
      '--brand-ink-dark': brand.inkDark,
    } as CSSProperties,
  };
}
