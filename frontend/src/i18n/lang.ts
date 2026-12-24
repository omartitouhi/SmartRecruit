import { storage } from '../lib/storage';

export type Lang = 'fr' | 'en';

const KEY = 'smartrecruit.lang';

/** French until the visitor chooses English; the choice is remembered. */
export const currentLang = (): Lang => (storage.get(KEY) === 'en' ? 'en' : 'fr');

/** Locale of dates and numbers. Read once: changing the language reloads the page. */
export const LOCALE = currentLang() === 'en' ? 'en-GB' : 'fr-FR';

export function setLang(lang: Lang) {
  storage.set(KEY, lang);
  window.location.reload();
}
