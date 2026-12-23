type Translate = (text: string) => string;

/**
 * Set only when the interface is in English. Kept on `globalThis` because Vite may bundle the JSX runtime apart from
 * the application: a module variable could then exist twice.
 */
const holder = globalThis as unknown as { smartrecruitTranslate?: Translate };

/** For the few texts that do not go through JSX (tab title…). */
export const translate: Translate = (text) => holder.smartrecruitTranslate?.(text) ?? text;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NUMBER = /^([\d\s.,\u202f\u00a0]*\d)\s(.+)$/;

/** Translator over a dictionary; what is not found comes back unchanged. */
export function createTranslator(dictionary: Record<string, string>): Translate {
  const patterns = Object.keys(dictionary)
    .filter((key) => key.includes('{}'))
    // The most precise pattern first.
    .sort((a, b) => b.length - a.length)
    .map((key) => ({ match: new RegExp(`^${key.split('{}').map(escape).join('(.*?)')}$`), to: dictionary[key] }));
  const known = new Map<string, string>();

  function find(text: string): string | undefined {
    if (Object.hasOwn(dictionary, text)) return dictionary[text];
    // A label put in the middle of a sentence: « confirmé·e ».
    const capital = text[0].toUpperCase() + text.slice(1);
    if (capital !== text && Object.hasOwn(dictionary, capital)) {
      const found = dictionary[capital];
      return found[0].toLowerCase() + found.slice(1);
    }
    const counted = NUMBER.exec(text);
    if (counted) {
      const rest = find(counted[2]);
      if (rest !== undefined) return `${counted[1]} ${rest}`;
    }
    // Long texts are written by people (descriptions, messages), not by the interface.
    if (text.length < 300) {
      for (const { match, to } of patterns) {
        const parts = match.exec(text);
        if (parts) return to.replace(/\{(\d)\}/g, (_, i: string) => t(parts[Number(i) + 1]));
      }
    }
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

export async function startEnglish() {
  const { EN } = await import('./en');
  const t = createTranslator(EN);
  holder.smartrecruitTranslate = t;
  document.documentElement.lang = 'en';
  const confirm = window.confirm.bind(window);
  window.confirm = (message) => confirm(message === undefined ? message : t(message));
}
