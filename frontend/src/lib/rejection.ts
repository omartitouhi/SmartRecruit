import type { RejectionReason } from '../types';

/** BE-APP-08 — motifs de refus : libellé du choix du recruteur, puis phrase lue par le candidat. */
export const REJECTION_REASON: Record<RejectionReason, { label: string; candidate: string }> = {
  SKILLS: { label: 'Compétences', candidate: 'Certaines compétences demandées par l’offre manquent à votre profil.' },
  EXPERIENCE: { label: 'Expérience', candidate: 'Votre expérience ne correspond pas à celle recherchée pour ce poste.' },
  POSITION_FILLED: { label: 'Poste pourvu', candidate: 'Le poste a été pourvu par une autre personne.' },
  OTHER: { label: 'Autre motif', candidate: 'Le recruteur a retenu un autre motif.' },
};

export const REJECTION_OPTIONS = Object.entries(REJECTION_REASON).map(([value, { label }]) => ({ value, label }));
