import type { Tone } from './format';
import type { EvaluationRecommendation, EvaluationSummary, Interview, InterviewCriterion, InterviewEvaluation } from '../types';

/** Grille d'évaluation d'entretien par défaut (BE-INT-03), dans l'ordre de l'API. */
export const EVALUATION_CRITERIA: { key: InterviewCriterion; label: string }[] = [
  { key: 'TECHNICAL_SKILLS', label: 'Compétences techniques' },
  { key: 'COMMUNICATION', label: 'Communication' },
  { key: 'MOTIVATION', label: 'Motivation' },
  { key: 'CULTURE_FIT', label: 'Adéquation culturelle' },
];

export const RECOMMENDATIONS: { id: EvaluationRecommendation; label: string; tone: Tone }[] = [
  { id: 'FAVORABLE', label: 'Favorable', tone: 'green' },
  { id: 'RESERVE', label: 'Réservé', tone: 'yellow' },
  { id: 'DEFAVORABLE', label: 'Défavorable', tone: 'red' },
];

export const recommendationLabel = (id: EvaluationRecommendation) => RECOMMENDATIONS.find((r) => r.id === id)!.label;

export const OPINION_MAX = 2000;

const average = (values: number[]) =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;

/** Même calcul que application-service : moyennes à 1 décimale, null sans évaluation. */
export function summarizeEvaluations(applicationId: string, evaluations: InterviewEvaluation[]): EvaluationSummary {
  const sorted = [...evaluations].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return {
    applicationId,
    count: sorted.length,
    criteria: EVALUATION_CRITERIA.map((c) => ({ ...c, average: average(sorted.map((e) => e.scores[c.key])) })),
    overallAverage: average(sorted.flatMap((e) => EVALUATION_CRITERIA.map((c) => e.scores[c.key]))),
    recommendations: {
      FAVORABLE: sorted.filter((e) => e.recommendation === 'FAVORABLE').length,
      RESERVE: sorted.filter((e) => e.recommendation === 'RESERVE').length,
      DEFAVORABLE: sorted.filter((e) => e.recommendation === 'DEFAVORABLE').length,
    },
    evaluations: sorted,
  };
}

/** Même règle que application-service : entretien confirmé (ou planifié sans statut), ou passé et non annulé. */
export function isEvaluable(interview: Interview | null | undefined, now = Date.now()) {
  if (!interview || interview.status === 'CANCELLED') return false;
  const confirmed = !interview.status || interview.status === 'CONFIRMED';
  const passed = !!interview.scheduledAt && new Date(interview.scheduledAt).getTime() <= now;
  return confirmed || passed;
}
