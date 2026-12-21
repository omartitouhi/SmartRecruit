import type { ApplicationStatus, RecruitmentStage, RecruitmentStep, RecruitmentStepRequest } from '../types';

export const MAX_STEPS = 6;
export const STEP_NAME_MAX = 80;
export const STEP_DURATION_MAX = 60;

export const RECRUITMENT_STAGES: RecruitmentStage[] = ['IN_REVIEW', 'INTERVIEW', 'ACCEPTED'];

/** Statuts qui avancent dans le parcours, du premier au dernier ; REJECTED et WITHDRAWN en sortent. */
const PROGRESS: ApplicationStatus[] = ['RECEIVED', ...RECRUITMENT_STAGES];

/** Statut associé par défaut à une étape d'après sa position (même règle que job-service, BE-JOB-22). */
export const defaultStage = (index: number, count: number): RecruitmentStage =>
  index === 0 ? 'IN_REVIEW' : index === count - 1 ? 'ACCEPTED' : 'INTERVIEW';

/**
 * Étape en cours d'une candidature : la première dont le statut associé est celui de la candidature, sinon la
 * dernière d'un statut antérieur. null tant que rien n'a commencé (RECEIVED) ou une fois le parcours fermé.
 */
export function currentStep(steps: RecruitmentStep[], status: ApplicationStatus): number | null {
  if (!RECRUITMENT_STAGES.includes(status as RecruitmentStage)) return null;
  const exact = steps.findIndex((s) => s.stage === status);
  if (exact >= 0) return exact;
  const earlier = steps.findLastIndex((s) => PROGRESS.indexOf(s.stage) < PROGRESS.indexOf(status));
  return earlier >= 0 ? earlier : null;
}

/** Une candidature refusée ou retirée : le parcours s'affiche fermé. */
export const isClosed = (status: ApplicationStatus) => status === 'REJECTED' || status === 'WITHDRAWN';

/** Étape en cours de saisie ; `key` la suit quand on la déplace, `stage` vide = statut selon la position. */
export interface StepDraft {
  key: number;
  name: string;
  duration: string;
  stage: RecruitmentStage | '';
}

let nextKey = 1;
export const newStep = (step: Partial<Omit<StepDraft, 'key'>> = {}): StepDraft => ({ key: nextKey++, name: '', duration: '', stage: '', ...step });

/** Étapes enregistrées telles que le formulaire les compare : les statuts déduits de la position restent implicites. */
export function editableSteps(steps: RecruitmentStep[] | undefined): RecruitmentStepRequest[] {
  const list = steps ?? [];
  const implicit = list.every((s, i) => s.stage === defaultStage(i, list.length));
  return list.map(({ name, duration, stage }) => ({ name, duration: duration ?? null, ...(implicit ? {} : { stage }) }));
}

export const toStepDrafts = (steps: RecruitmentStepRequest[]) =>
  steps.map((s) => newStep({ name: s.name, duration: s.duration ?? '', stage: s.stage ?? '' }));

export const toSteps = (drafts: StepDraft[]): RecruitmentStepRequest[] =>
  drafts.map((d) => ({ name: d.name.trim(), duration: d.duration.trim() || null, ...(d.stage ? { stage: d.stage } : {}) }));
