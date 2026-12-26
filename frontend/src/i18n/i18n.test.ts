import { parseAst } from 'vite';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LETTER } from '../lib/offers';
import { AR } from './ar';
import { EN, SAME } from './en';
import { createTranslator } from './translate';

describe('translator (FE-UI-01)', () => {
  const t = createTranslator({
    Offres: 'Jobs',
    offre: 'job',
    offres: 'jobs',
    'Confirmé·e': 'Mid-level',
    'Supprimer « {} » ?': 'Delete “{0}”?',
    'Clôture dans {}': 'Closes in {0}',
    jours: 'days',
  });

  it('keeps French when a text has no translation', () => {
    expect(t('Texte inconnu')).toBe('Texte inconnu');
  });

  it('keeps the spaces around, translates counts, computed parts and lists', () => {
    expect(t(' Offres ')).toBe(' Jobs ');
    expect(t('1,200 offres')).toBe('1,200 jobs');
    expect(t('Supprimer « Refus » ?')).toBe('Delete “Refus”?');
    expect(t('Clôture dans 3 jours')).toBe('Closes in 3 days');
    expect(t('CDI · Confirmé·e')).toBe('CDI · Mid-level');
    expect(t('confirmé·e')).toBe('mid-level');
  });
});

type Node = { type: string; [key: string]: unknown };

const FRENCH = /[àâçéèêëîïôöùûœ’«»…]/i;
const SENTENCE = (s: string) => FRENCH.test(s) || /^[A-Z][a-z]+$/.test(s) || (/[a-z]{2,} [a-zA-Z]{2,}/.test(s) && /^[A-Z{]|[.?!]$/.test(s));
const HIDDEN_PROPS = /^(className|style|to|id|d|type|autoComplete|name|key|tone|variant)$/;

/** Texts a source file displays: JSX text, and the literals that read like a sentence or a label. */
function displayedTexts(source: string, lang: 'ts' | 'tsx'): string[] {
  const found: string[] = [];
  const add = (text: string) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (/[A-Za-zÀ-ÿ]{2}/.test(clean)) found.push(clean);
  };
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object' || typeof (value as Node).type !== 'string') return;
    const node = value as Node;
    if (node.type === 'ImportDeclaration') return;
    if (/^TS/.test(node.type) && !/^TS(As|NonNull|Satisfies)/.test(node.type)) return;
    if (node.type === 'JSXAttribute' && HIDDEN_PROPS.test(String((node.name as Node).name))) return;
    if (node.type === 'JSXText') add(String(node.value));
    if (node.type === 'Literal' && typeof node.value === 'string' && SENTENCE(node.value)) add(node.value);
    if (node.type === 'TemplateLiteral') {
      const text = (node.quasis as { value: { cooked: string } }[]).map((q) => q.value.cooked).join('{}');
      if (SENTENCE(text) || /^[A-Z][a-z]+ .*\{\}/.test(text)) add(text);
    }
    Object.values(node).forEach(visit);
  };
  visit(parseAst(source, { lang }));
  return found;
}

describe('English dictionary (FE-UI-01)', () => {
  const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.*', '!../{test,i18n,types}/**', '!../api/mock/**'], {
    query: '?raw',
    import: 'default',
    eager: true,
  });
  /** Stored in the offer, an offer letter or an interview, which stay in French. */
  const NOT_SHOWN = new Set([
    'Profil recherché {}',
    'Ce que nous offrons {}',
    'contrat à durée indéterminée (CDI)',
    'contrat à durée déterminée (CDD)',
    // A question of the company, kept as it is.
    'Racontez une réalisation où vous avez utilisé {} : qu’avez-vous fait vous-même, et avec quel résultat ?',
    DEFAULT_LETTER.replace(/\s+/g, ' '),
  ]);

  it('has every displayed text', () => {
    const missing = Object.entries(sources).flatMap(([file, source]) =>
      displayedTexts(source, file.endsWith('x') ? 'tsx' : 'ts')
        .filter((text) => !(text in EN) && !SAME.has(text) && !NOT_SHOWN.has(text))
        .map((text) => `${file} : ${text}`),
    );
    expect(missing).toEqual([]);
  });

  /** A part without its number would be shown as is. */
  const wrongParts = (dictionary: Record<string, string>) =>
    Object.entries(dictionary).filter(([fr, text]) => {
      const parts = fr.split('{}').length - 1;
      return text.includes('{}') || [...text.matchAll(/\{(\d)\}/g)].some((m) => Number(m[1]) >= parts);
    });

  it('uses only the computed parts its French text has', () => {
    expect(wrongParts(EN)).toEqual([]);
    expect(wrongParts(AR)).toEqual([]);
  });

  it('has every text in Arabic too, written in Arabic', () => {
    expect(Object.keys(EN).filter((fr) => !(fr in AR))).toEqual([]);
    expect(Object.keys(AR).filter((fr) => !(fr in EN) && !SAME.has(fr))).toEqual([]);
    const latin = Object.entries(AR).filter(([fr, text]) => !/[\u0600-\u06ff]/.test(text) && /[a-zà-ÿ]{4}/i.test(fr.replace(/https?:\S+/g, '')));
    expect(latin.map(([fr]) => fr)).toEqual([]);
  });

  it('keeps every computed part in Arabic, except those of a plural', () => {
    const lost = Object.entries(AR).filter(([fr, text]) => {
      if (text.split('|').length === 4) return false;
      const parts = fr.split('{}').length - 1;
      return Array.from({ length: parts }, (_, i) => `{${i}}`).some((part) => !text.includes(part));
    });
    expect(lost).toEqual([]);
  });
});
