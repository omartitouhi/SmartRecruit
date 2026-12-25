// Centre d'équité de l'IA (BE-FAIR-02, BE-FAIR-03), API_CONTRACTS.md §3.

import type { ApplicationStatus } from './enums';

export type FairnessMeasure = 'SCORE' | 'INTERVIEW' | 'ACCEPTANCE';
export type FairnessDimensionKey = 'EDUCATION' | 'LOCATION' | 'EXPERIENCE';

/** Une mesure est null quand elle repose sur moins de `minGroupSize` candidats. */
export interface FairnessGroup {
  /** Niveau (`BAC_5`…), tranche d'expérience (`UNDER_2`…) ou nom de la ville. */
  key: string;
  applications: number;
  candidates: number;
  averageScore: number | null;
  /** En %, comme `acceptanceRate` (sur les candidatures décidées). */
  interviewRate: number | null;
  acceptanceRate: number | null;
}

export interface FairnessGap {
  measure: FairnessMeasure;
  group: string;
  value: number;
  /** Groupe dont la valeur est la plus haute. */
  reference: string;
  referenceValue: number;
  /** ALERT : le hasard l'explique difficilement ; WATCH : trop peu de candidats pour conclure. */
  level: 'ALERT' | 'WATCH';
}

export interface FairnessDimension {
  key: FairnessDimensionKey;
  /** Le score tient compte de ce critère : un écart est en partie attendu. */
  usedByScore: boolean;
  groups: FairnessGroup[];
  hiddenApplications: number;
  unknownApplications: number;
  gaps: FairnessGap[];
}

export interface FairnessEngine {
  /** null : score calculé avant l'enregistrement du moteur. */
  engine: 'rules' | 'llm' | null;
  model: string | null;
  scores: number;
  averageScore: number;
  firstAt: string | null;
  lastAt: string | null;
}

export interface FairnessReport {
  applications: number;
  scored: number;
  averageScore: number | null;
  minGroupSize: number;
  dimensions: FairnessDimension[];
  engines: FairnessEngine[];
  humanReviews: { pending: number; answered: number; changed: number; averageAnswerDays: number | null };
}

export type HumanReviewOutcome = 'CONFIRMED' | 'SCORE_SET_ASIDE' | 'REOPENED';

/** Demande vue par le candidat ; en attente tant que `answeredAt` est null. */
export interface HumanReview {
  id: string;
  applicationId: string;
  reason: string | null;
  requestedAt: string;
  answeredAt: string | null;
  outcome: HumanReviewOutcome | null;
  message: string | null;
}

/** Demande vue par l'équipe de recrutement. */
export interface TeamHumanReview extends HumanReview {
  jobId: string;
  candidateId: string;
  anonymous: boolean;
  applicationStatus: ApplicationStatus;
  score: number | null;
  /** Auteur du refus en cause : mieux vaut que quelqu'un d'autre réponde. */
  decidedBy: string | null;
  answeredBy: string | null;
}
