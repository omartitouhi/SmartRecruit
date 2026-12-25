import type { FairnessDimension, FairnessDimensionKey, FairnessEngine, FairnessGap, FairnessMeasure, HumanReviewOutcome } from '../types';
import { EDUCATION_LABEL, formatScore, type Tone } from './format';

/** Limites de l'API (BE-FAIR-03). */
export const REVIEW_REQUEST_MAX = 1000;
export const REVIEW_ANSWER_MAX = 2000;

export const DIMENSION_LABEL: Record<FairnessDimensionKey, string> = {
  EDUCATION: 'Formation',
  LOCATION: 'Lieu',
  EXPERIENCE: 'Expérience',
};

export const MEASURE_LABEL: Record<FairnessMeasure, string> = {
  SCORE: 'Score moyen',
  INTERVIEW: 'Passage en entretien',
  ACCEPTANCE: 'Acceptation',
};

const EXPERIENCE_BAND: Record<string, string> = {
  UNDER_2: 'Moins de 2 ans',
  FROM_2_TO_5: 'De 2 à 5 ans',
  FROM_5_TO_8: 'De 5 à 8 ans',
  OVER_8: '8 ans et plus',
};

export const groupLabel = (dimension: FairnessDimensionKey, key: string) =>
  (dimension === 'EDUCATION' ? (EDUCATION_LABEL as Record<string, string>)[key] : dimension === 'EXPERIENCE' ? EXPERIENCE_BAND[key] : null) ?? key;

export const measureValue = (measure: FairnessMeasure, value: number) =>
  measure === 'SCORE' ? `${formatScore(value)}/100` : `${formatScore(value)} %`;

/** « Passage en entretien : 15 % pour « Sfax », 50 % pour « Tunis » ». */
export function gapText({ key }: FairnessDimension, { measure, group, value, reference, referenceValue }: FairnessGap) {
  const [low, high] = [value, referenceValue].map((v) => measureValue(measure, v));
  return `${MEASURE_LABEL[measure]} : ${low} pour « ${groupLabel(key, group)} », ${high} pour « ${groupLabel(key, reference)} »`;
}

export const engineLabel = (engine: FairnessEngine['engine'] | undefined) =>
  engine === 'rules' ? 'Règles de calcul' : engine === 'llm' ? 'Modèle de langage' : 'Moteur non enregistré';

export const OUTCOME: Record<HumanReviewOutcome, { label: string; tone: Tone; choice: string }> = {
  CONFIRMED: { label: 'Rien ne change', tone: 'grey', choice: 'Confirmer : rien ne change' },
  SCORE_SET_ASIDE: { label: 'Score écarté', tone: 'yellow', choice: 'Écarter le score : l’équipe n’en tient plus compte' },
  REOPENED: { label: 'Candidature rouverte', tone: 'green', choice: 'Rouvrir la candidature refusée' },
};
