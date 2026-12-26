import { storage } from '../lib/storage';

export type Lang = 'fr' | 'en' | 'ar';

export const LANGS: { code: Lang; name: string; short: string }[] = [
  { code: 'fr', name: 'Français', short: 'FR' },
  { code: 'en', name: 'English', short: 'EN' },
  { code: 'ar', name: 'العربية', short: 'ع' },
];

const KEY = 'smartrecruit.lang';

/** French until the visitor chooses another language; the choice is remembered. */
export const currentLang = (): Lang => LANGS.find((l) => l.code === storage.get(KEY))?.code ?? 'fr';

/** Locale of dates and numbers. Read once: changing the language reloads the page. */
export const LOCALE = { fr: 'fr-FR', en: 'en-GB', ar: 'ar-TN' }[currentLang()];

export function setLang(lang: Lang) {
  storage.set(KEY, lang);
  window.location.reload();
}
