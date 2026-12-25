import { canMove } from './kanban';
import { APPLICATION_STATUS, STATUS_ACTION } from './format';
import type { PipelineRequest } from '../api/pipelines';
import type { Application, ApplicationStatus, Pipeline, PipelineStage, PipelineTrigger, RecruitmentStep, StagePhase } from '../types';

export const MAX_STAGES = 10;
export const STAGE_NAME_MAX = 60;
export const MAX_CRITERIA = 8;
export const CRITERION_MAX = 60;
export const MAX_INTERVIEWERS = 10;
export const BULK_MAX = 100;

export const PHASES: StagePhase[] = ['IN_REVIEW', 'INTERVIEW'];

/** Étapes d'une entreprise qui n'en a pas défini, avec les mêmes identifiants que application-service. */
export const STANDARD_STAGES: PipelineStage[] = [
  { id: '00000000-0000-0000-0000-000000000001', name: 'En revue', phase: 'IN_REVIEW', criteria: [], interviewers: [] },
  { id: '00000000-0000-0000-0000-000000000002', name: 'Entretien', phase: 'INTERVIEW', criteria: [], interviewers: [] },
];

export const standardPipeline = (companyId = ''): Pipeline => ({
  companyId,
  jobId: null,
  source: 'STANDARD',
  stages: STANDARD_STAGES.map((s) => ({ ...s })),
  rules: [],
});

/** Colonne du pipeline : un statut fixe, ou une étape de l'offre. */
export interface Place {
  id: string;
  label: string;
  /** Texte du bouton qui y déplace une candidature. */
  action: string;
  status: ApplicationStatus;
  /** Absent pour un statut fixe et pour les étapes standard : le statut suffit. */
  stageId?: string;
}

const fixed = (status: ApplicationStatus): Place => ({
  id: status,
  label: APPLICATION_STATUS[status].label,
  action: STATUS_ACTION[status] ?? '',
  status,
});

/** Reçue, les étapes de l'offre, Acceptée, Non retenue. */
export function placesOf({ source, stages }: Pick<Pipeline, 'source' | 'stages'>): Place[] {
  const middle = source === 'STANDARD'
    ? PHASES.map(fixed)
    : stages.map((s) => ({ id: s.id, label: s.name, action: `Passer à « ${s.name} »`, status: s.phase, stageId: s.id }));
  return [fixed('RECEIVED'), ...middle, fixed('ACCEPTED'), fixed('REJECTED')];
}

type Placed = Pick<Application, 'status' | 'stageId'>;

/** Place d'une candidature : son étape, sinon la première de son statut ; undefined si elle est retirée. */
export const placeOf = (places: Place[], { status, stageId }: Placed) =>
  places.find((p) => p.status === status && p.stageId !== undefined && p.stageId === stageId) ?? places.find((p) => p.status === status);

/** On change librement d'étape au sein d'un statut ; entre deux statuts, seules les transitions autorisées. */
export function canGo(places: Place[], application: Placed, to: Place) {
  const from = placeOf(places, application);
  if (!from || from.id === to.id) return false;
  return application.status === to.status ? to.stageId !== undefined : canMove(application.status, to.status);
}

export const destinations = (places: Place[], application: Placed) => places.filter((to) => canGo(places, application, to));

/** L'étape suivante, celle que l'on propose d'abord ; un refus ou un retour en arrière n'en est jamais une. */
export function nextPlace(places: Place[], application: Placed) {
  const from = placeOf(places, application);
  if (!from) return undefined;
  return places.slice(places.indexOf(from) + 1).find((to) => to.status !== 'REJECTED' && canGo(places, application, to));
}

/** Actions courantes d'une candidature : l'étape suivante, accepter après un entretien, ne pas retenir. */
export function mainMoves(places: Place[], application: Placed) {
  const next = nextPlace(places, application);
  return destinations(places, application).filter((to) => to === next || to.status === 'ACCEPTED' || to.status === 'REJECTED');
}

export const TRIGGERS: { id: PipelineTrigger; label: string; hint: string }[] = [
  {
    id: 'SCREENING_PASSED',
    label: 'Quand les réponses de présélection sont celles attendues',
    hint: 'Pour les offres dont au moins une question a une réponse attendue.',
  },
  {
    id: 'TEST_PASSED',
    label: 'Quand le test technique est réussi',
    hint: 'Pour les offres avec un test, dès que la note minimale est atteinte.',
  },
];

/** Étape en cours de saisie ; `key` la suit quand on la déplace, `id` est celui de l'étape enregistrée. */
export interface StageDraft {
  key: number;
  id?: string;
  name: string;
  phase: StagePhase;
  criteria: string[];
  interviewers: string[];
}

export type RuleDrafts = Record<PipelineTrigger, { target: number | null; message: string }>;

export interface PipelineDraft {
  stages: StageDraft[];
  rules: RuleDrafts;
}

let nextKey = 1;
export const newStage = (phase: StagePhase, stage: Partial<Omit<StageDraft, 'key' | 'phase'>> = {}): StageDraft => ({
  key: nextKey++,
  name: '',
  phase,
  criteria: [],
  interviewers: [],
  ...stage,
});

export function toDraft({ stages, rules }: Pick<Pipeline, 'stages' | 'rules'>): PipelineDraft {
  const drafts = stages.map(({ phase, ...stage }) => newStage(phase, stage));
  const rule = (trigger: PipelineTrigger) => {
    const found = rules.find((r) => r.trigger === trigger);
    return { target: drafts.find((s) => s.id === found?.targetStageId)?.key ?? null, message: found?.message ?? '' };
  };
  return { stages: drafts, rules: { SCREENING_PASSED: rule('SCREENING_PASSED'), TEST_PASSED: rule('TEST_PASSED') } };
}

/** Les étapes d'examen viennent toujours avant celles d'entretien. */
export const inOrder = (stages: StageDraft[]) => PHASES.flatMap((phase) => stages.filter((s) => s.phase === phase));

export function toRequest({ stages, rules }: PipelineDraft): PipelineRequest {
  const ordered = inOrder(stages);
  return {
    stages: ordered.map(({ id, name, phase, criteria, interviewers }) => ({ ...(id ? { id } : {}), name: name.trim(), phase, criteria, interviewers })),
    rules: TRIGGERS.flatMap(({ id: trigger }) => {
      const targetStage = ordered.findIndex((s) => s.key === rules[trigger].target);
      return targetStage < 0 ? [] : [{ trigger, targetStage, message: rules[trigger].message.trim() || null }];
    }),
  };
}

/** Erreurs par clé d'étape. */
export function stageErrors(stages: StageDraft[]): Record<number, string> {
  const errors: Record<number, string> = {};
  const names = new Set<string>();
  for (const { key, name } of inOrder(stages)) {
    const folded = name.trim().toLowerCase();
    if (!folded) errors[key] = 'Donnez un nom à cette étape.';
    else if (names.has(folded)) errors[key] = 'Une autre étape porte déjà ce nom.';
    names.add(folded);
  }
  return errors;
}

/**
 * Étapes annoncées dans l'offre (FE-JOB-22) reprises comme pipeline. La n-ième étape d'un type garde l'identifiant de
 * celle qu'elle remplace : ses candidats la suivent.
 */
export function fromAnnounced(steps: RecruitmentStep[], current: StageDraft[]): StageDraft[] {
  return PHASES.flatMap((phase) => {
    const existing = current.filter((s) => s.phase === phase);
    const announced = steps.filter((s) => s.stage === phase);
    if (!announced.length) return existing;
    return announced.map(({ name }, i) =>
      existing[i] ? { ...existing[i], name: name.slice(0, STAGE_NAME_MAX) } : newStage(phase, { name: name.slice(0, STAGE_NAME_MAX) }),
    );
  });
}
