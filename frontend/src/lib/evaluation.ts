import type { Tone } from './format';
import type { EvaluationRecommendation, EvaluationSummary, Interview, InterviewEvaluation } from '../types';

/** Grille d'évaluation d'entretien par défaut (BE-INT-03), dans l'ordre de l'API. */
export const EVALUATION_CRITERIA: { key: string; label: string }[] = [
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

/** Même calcul que application-service : moyennes à 1 décimale, null sans évaluation. `grid` : la grille de l'étape. */
export function summarizeEvaluations(applicationId: string, evaluations: InterviewEvaluation[], grid = EVALUATION_CRITERIA): EvaluationSummary {
  const former = [...new Set(evaluations.flatMap((e) => Object.keys(e.scores)))]
    .filter((key) => !grid.some((c) => c.key === key))
    .map((key) => ({ key, label: EVALUATION_CRITERIA.find((c) => c.key === key)?.label ?? key, current: false }));
  const criteria = [...grid.map((c) => ({ ...c, current: true })), ...former];
  const sorted = [...evaluations].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const scored = (key: string) => sorted.flatMap((e) => e.scores[key] ?? []);
  return {
    applicationId,
    count: sorted.length,
    criteria: criteria.map((c) => ({ ...c, average: average(scored(c.key)) })),
    overallAverage: average(sorted.flatMap((e) => Object.values(e.scores))),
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
