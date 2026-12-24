import type { SubscriptionPlan } from '../types';

/** Same value as job-service (BE-SUB-01). */
export const FREE_ACTIVE_OFFERS = 3;

export const PLAN_LABEL: Record<SubscriptionPlan, string> = { FREE: 'Gratuite', PREMIUM: 'Premium' };

/** Ce qui change entre les deux offres, puis ce qui est commun. */
export const COMPARISON: { feature: string; FREE: string; PREMIUM: string }[] = [
  { feature: 'Offres d’emploi en ligne', FREE: `${FREE_ACTIVE_OFFERS} à la fois`, PREMIUM: 'Sans limite' },
  { feature: 'Classement des candidats par score', FREE: 'Oui', PREMIUM: 'Oui' },
  { feature: 'Équipe, messagerie et entretiens', FREE: 'Oui', PREMIUM: 'Oui' },
  { feature: 'API et webhook', FREE: 'Oui', PREMIUM: 'Oui' },
];
