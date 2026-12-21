import type { ReviewCriterion, ReviewStatus } from '../types';
import type { Tone } from './format';

/** BE-COMP-06 — critères d'un avis, dans l'ordre d'affichage. */
export const REVIEW_CRITERIA: { key: ReviewCriterion; label: string }[] = [
  { key: 'PROCESS', label: 'Déroulement du recrutement' },
  { key: 'COMMUNICATION', label: 'Communication' },
  { key: 'TRANSPARENCY', label: 'Transparence sur le poste' },
  { key: 'WELCOME', label: 'Accueil et respect' },
];

export const REVIEW_COMMENT_MAX = 2000;
export const REVIEW_REASON_MAX = 500;

export const REVIEW_STATUS: Record<ReviewStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'En attente de modération', tone: 'yellow' },
  PUBLISHED: { label: 'Publié', tone: 'green' },
  HIDDEN: { label: 'Masqué', tone: 'red' },
};
