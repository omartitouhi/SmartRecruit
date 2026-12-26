import type { Lang } from './lang';

type Translate = (text: string) => string;

/**
 * Set only when the interface is not in French. Kept on `globalThis` because Vite may bundle the JSX runtime apart from
 * the application: a module variable could then exist twice.
 */
const holder = globalThis as unknown as { smartrecruitTranslate?: Translate };

/** For the few texts that do not go through JSX (tab title…). */
export const translate: Translate = (text) => holder.smartrecruitTranslate?.(text) ?? text;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * A unit with four forms: 1, 2, 3 to 10, then the others. Arabic counts so: « شهر واحد|شهران|أشهر|شهرا ».
 * Undefined for any other text, which may contain a single « | ».
 */
function formsOf(text: string | undefined) {
  const forms = text?.split('|');
  return forms?.length === 4 ? forms : undefined;
}

function pickForm(number: string, [one, two, few, many]: string[]) {
  const n = /^\d+$/.test(number) ? Number(number) : NaN;
  if (n === 1) return one;
  if (n === 2) return two;
  const end = n % 100;
  return n === 0 || (end >= 3 && end <= 10) ? few : many;
}

/** 1 and 2 are said by the word itself: « شهران », not « 2 شهران ». */
const count = (number: string, forms: string[]) =>
  number === '1' || number === '2' ? pickForm(number, forms) : `${number} ${pickForm(number, forms)}`;

const NUMBER = /^([\d\s.,\u202f\u00a0]*\d)\s(.+)$/;

/**
 * What a computed part may contain. « {} an{} » and « {} sur {} » would otherwise match any sentence: a very short text
 * takes numbers only, and a part glued to a word is the mark of its plural.
 */
function matcher(key: string) {
  const glued = /\p{L}\{\}/u.test(key);
  const numbers = /^\{\} \p{L}{1,3}(\{\}| \{\})?$/u.test(key);
  const pieces = key.split('{}');
  const source = pieces.slice(1).reduce((before, piece, i) => {
    const part = /\p{L}$/u.test(pieces[i]) ? '([sx]?)' : numbers || (glued && i === 0) ? '([\\d\\s.,]*\\d)' : '(.*?)';
    return before + part + escape(piece);
  }, escape(pieces[0]));
  return new RegExp(`^${source}$`);
}

/** Translator over a dictionary; what is not found comes back unchanged. */
export function createTranslator(dictionary: Record<string, string>): Translate {
  const patterns = Object.keys(dictionary)
    .filter((key) => key.includes('{}'))
    // The most precise pattern first.
    .sort((a, b) => b.length - a.length)
    .map((key) => ({ match: matcher(key), to: dictionary[key] }));
  const known = new Map<string, string>();

  /** A unit without its number: « offres ». */
  const alone = (found: string) => formsOf(found)?.[2] ?? found;

  function fill(to: string, parts: string[]) {
    const forms = formsOf(to);
    const sentence = forms ? pickForm(parts[0], forms) : to;
    return sentence.replace(/\{(\d)\}(?: \{(\d)\})?/g, (_, i: string, j?: string) => {
      const first = parts[Number(i)];
      if (j === undefined) return t(first);
      // « {0} {1} »: a number and its unit are translated together, for the right form.
      const pair = `${first} ${parts[Number(j)]}`;
      const together = t(pair);
      return together === pair ? `${t(first)} ${t(parts[Number(j)])}` : together;
    });
  }

  function find(text: string): string | undefined {
    if (Object.hasOwn(dictionary, text)) return alone(dictionary[text]);
    // A label put in the middle of a sentence: « confirmé·e ».
    const capital = text[0].toUpperCase() + text.slice(1);
    if (capital !== text && Object.hasOwn(dictionary, capital)) {
      const found = alone(dictionary[capital]);
      return found[0].toLowerCase() + found.slice(1);
    }
    const counted = NUMBER.exec(text);
    if (counted && !text.includes(' · ')) {
      const forms = formsOf(dictionary[counted[2]]);
      if (forms) return count(counted[1], forms);
      const rest = find(counted[2]);
      if (rest !== undefined) return `${counted[1]} ${rest}`;
    }
    // Long texts are written by people (descriptions, messages), not by the interface.
    if (text.length < 300) {
      for (const { match, to } of patterns) {
        const parts = match.exec(text);
        if (parts) return fill(to, parts.slice(1));
      }
    }
    if (text.startsWith('· ')) return `· ${t(text.slice(2))}`;
    return text.includes(' · ') ? text.split(' · ').map(t).join(' · ') : undefined;
  }

  function t(raw: string): string {
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!text) return raw;
    let found = known.get(text);
    if (found === undefined) {
      found = find(text) ?? '';
      if (known.size > 5000) known.clear();
      known.set(text, found);
    }
    if (!found) return raw;
    // JSX leaves the spaces around an expression in the text.
    return raw.slice(0, raw.length - raw.trimStart().length) + found + raw.slice(raw.trimEnd().length);
  }
  return t;
}

/** Downloads the dictionary of the language and sets the direction of the page. */
export async function startLang(lang: Exclude<Lang, 'fr'>) {
  const dictionary = lang === 'ar' ? (await import('./ar')).AR : (await import('./en')).EN;
  const t = createTranslator(dictionary);
  holder.smartrecruitTranslate = t;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  const confirm = window.confirm.bind(window);
  window.confirm = (message) => confirm(message === undefined ? message : t(message));
}
