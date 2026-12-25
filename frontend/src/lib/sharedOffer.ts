import { isWebAddress } from './tracker';

/** Offre envoyée par l'extension de navigateur, dans l'adresse de la page après `#` (FE-TRACK-09). */
export interface SharedOffer {
  url: string;
  text: string;
}

const KEY = 'smartrecruit.shared-offer';
const PREFIX = '#offre=';

/** Au démarrage : garde l'offre pour l'onglet, car la connexion change d'adresse, et la retire de l'adresse affichée. */
export function catchSharedOffer() {
  if (!location.hash.startsWith(PREFIX)) return;
  try {
    const offer = JSON.parse(decodeURIComponent(location.hash.slice(PREFIX.length))) as Partial<SharedOffer> | null;
    const url = typeof offer?.url === 'string' && isWebAddress(offer.url) ? offer.url.slice(0, 2000) : '';
    const text = typeof offer?.text === 'string' ? offer.text.slice(0, 30_000) : '';
    if (text) sessionStorage.setItem(KEY, JSON.stringify({ url, text } satisfies SharedOffer));
  } catch {
    // A damaged link: the page opens empty.
  }
  history.replaceState(history.state, '', location.pathname + location.search);
}

export function sharedOffer(): SharedOffer | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as SharedOffer | null;
  } catch {
    return null;
  }
}

export const forgetSharedOffer = () => {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Storage refused by the browser: nothing was kept.
  }
};
