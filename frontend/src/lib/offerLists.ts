import type { CompanyPublic, Job } from '../types';

/** BE-JOB-23 / BE-COMP-14 — limites des listes libres d'une offre et d'une entreprise. */
export const MAX_BENEFITS = 20;
export const BENEFIT_MAX = 60;
export const MAX_TAGS = 5;
export const TAG_MAX = 30;

/** Avantages proposés à la saisie ; le texte reste libre. */
export const BENEFIT_SUGGESTIONS = [
  'Mutuelle',
  'Tickets restaurant',
  'Télétravail',
  'Horaires flexibles',
  'Formation',
  'Transport',
  'Prime annuelle',
  'Congés supplémentaires',
  'Salle de sport',
  'Crèche',
];

export const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Même nettoyage que les services : espaces retirés, vides et doublons (sans casse) écartés. */
export const cleanList = (items: string[]) =>
  items
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((s, i, all) => all.findIndex((other) => sameText(other, s)) === i);

/** Message d'erreur d'une liste (nombre ou longueur), sinon undefined. */
export function listIssue(items: string[], max: number, itemMax: number) {
  if (items.length > max) return `${max} au maximum.`;
  if (items.some((s) => s.length > itemMax)) return `${itemMax} caractères au maximum chacun.`;
  return undefined;
}

/** Règle commune du logo et de la bannière d'une entreprise. */
export const isImageUrl = (url: string) => /^https?:\/\//.test(url) && url.length <= 500;

/** Avantages à afficher : ceux de l'offre, sinon ceux de l'entreprise. */
export function offerBenefits(job: Pick<Job, 'benefits'>, company: Pick<CompanyPublic, 'benefits'> | null | undefined) {
  if (job.benefits?.length) return { items: job.benefits, inherited: false };
  return { items: company?.benefits ?? [], inherited: true };
}
