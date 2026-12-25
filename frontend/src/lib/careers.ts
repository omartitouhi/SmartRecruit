/** BE-COMP-17 / FE-COMP-17 — adresses publiques d'une entreprise : site carrières, flux XML et widget. */

/** Même règle que user-service. */
const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
export const SLUG_MAX = 40;

export const slugIssue = (slug: string) =>
  SLUG.test(slug) ? undefined : 'De 3 à 40 caractères : lettres minuscules sans accent, chiffres et tirets.';

export const careersPath = (slug: string) => `/careers/${slug}`;
/** Servi par nginx (frontend/nginx.conf). */
export const feedPath = (companyId: string) => `/feeds/${companyId}.xml`;
export const applyPath = (jobId: string) => `/jobs/${jobId}/apply`;

/** Code à coller dans une page du site de l'entreprise ; voir public/widget.js. */
export const widgetSnippet = (slug: string, origin = location.origin) =>
  `<script src="${origin}/widget.js" data-company="${slug}" async></script>`;

/** Hauteur de la liste intégrée, envoyée à la page qui la contient. */
export const WIDGET_HEIGHT = 'smartrecruit:height';
