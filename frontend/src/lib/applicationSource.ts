import type { ApplicationSource } from '../types';

/** FE-DASH-05 — origine d'une candidature : `?src=` dans l'adresse de l'offre, gardée dans l'onglet jusqu'à l'envoi. */
const BY_PARAM = {
  careers: 'CAREER_SITE',
  widget: 'WIDGET',
  feed: 'JOB_FEED',
  alert: 'JOB_ALERT',
  invitation: 'INVITATION',
  share: 'SHARED_LINK',
} as const satisfies Record<string, ApplicationSource>;

export type SourceParam = keyof typeof BY_PARAM;

const JOB_PAGE = /^(?:\/candidate)?\/jobs\/([^/]+)/;
const key = (jobId: string) => `smartrecruit.source.${jobId}`;
const known = (param: string | null): param is SourceParam => param !== null && Object.hasOwn(BY_PARAM, param);

export const withSource = (path: string, source: SourceParam) => `${path}?src=${source}`;

/** À chaque changement de page ; les redirections et la connexion peuvent ensuite perdre le paramètre. */
export function rememberSource(pathname: string, search: string) {
  const jobId = JOB_PAGE.exec(pathname)?.[1];
  const param = new URLSearchParams(search).get('src');
  if (!jobId || !known(param)) return;
  try {
    sessionStorage.setItem(key(jobId), param);
  } catch {
    // Storage refused: the application counts as made on the platform.
  }
}

export function sourceOf(jobId: string): ApplicationSource | undefined {
  try {
    const param = sessionStorage.getItem(key(jobId));
    return known(param) ? BY_PARAM[param] : undefined;
  } catch {
    return undefined;
  }
}
