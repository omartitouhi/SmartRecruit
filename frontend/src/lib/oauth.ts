import type { Role } from '../types';

export const OAUTH_LABEL = { google: 'Google', linkedin: 'LinkedIn' } as const;
export type OAuthProvider = keyof typeof OAUTH_LABEL;
export const isOAuthProvider = (value: string | undefined): value is OAuthProvider => value !== undefined && value in OAUTH_LABEL;

const KEY = 'smartrecruit_oauth';

/** Ce qu'il faut retrouver au retour du fournisseur ; `state` prouve que la connexion a commencé dans cet onglet. */
export interface PendingOAuth {
  state: string;
  next: string | null;
  role: Role | null;
}

export function rememberOAuth(pending: PendingOAuth) {
  sessionStorage.setItem(KEY, JSON.stringify(pending));
}

/** Une seule lecture : la connexion en attente est oubliée. */
export function takeOAuth(): PendingOAuth | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return raw ? (JSON.parse(raw) as PendingOAuth) : null;
  } catch {
    return null;
  }
}
