import type { ReferenceCriterion, ReferenceRelation, ReferenceStatus, WorkAgain } from '../api/references';
import type { Tone } from './format';

/** Ce que la personne citée était pour le candidat. */
export const RELATION_LABEL: Record<ReferenceRelation, string> = {
  MANAGER: 'Responsable',
  COLLEAGUE: 'Collègue',
  REPORT: 'Membre de l’équipe dirigée',
  CLIENT: 'Client ou partenaire',
};

export const CRITERION_LABEL: Record<ReferenceCriterion, string> = {
  SKILLS: 'Compétences dans son métier',
  RELIABILITY: 'Fiabilité',
  TEAMWORK: 'Travail en équipe',
  COMMUNICATION: 'Communication',
};

export const REFERENCE_STATUS: Record<ReferenceStatus, { label: string; tone: Tone }> = {
  WAITING: { label: 'Réponse attendue', tone: 'yellow' },
  ANSWERED: { label: 'Réponse reçue', tone: 'green' },
  REFUSED: { label: 'Ne souhaite pas répondre', tone: 'grey' },
  EXPIRED: { label: 'Lien expiré', tone: 'red' },
};

export const WORK_AGAIN_LABEL: Record<WorkAgain, string> = {
  YES: 'Oui, sans hésiter',
  MAYBE: 'Peut-être',
  NO: 'Non',
};
