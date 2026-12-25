// Premier entretien mené par l'IA (BE-AIINT-01 à 05) — API_CONTRACTS.md §7.18.

export interface FirstInterviewQuestion {
  /** Un critère différent par question. */
  criterion: string;
  text: string;
}

export interface FirstInterviewSetup {
  jobId: string;
  /** false : questions proposées, tant que l'entreprise n'a rien enregistré. */
  saved: boolean;
  enabled: boolean;
  autoInvite: boolean;
  questions: FirstInterviewQuestion[];
  followUps: number;
  daysToAnswer: number;
  retentionDays: number;
}

/** Ce que tout le monde lit sur l'offre, avant de postuler. */
export interface FirstInterviewAnnouncement {
  enabled: boolean;
  questions: number;
  daysToAnswer: number;
  retentionDays: number;
}

export type FirstInterviewStatus = 'INVITED' | 'IN_PROGRESS' | 'COMPLETED' | 'ERASED';
export type FirstInterviewMode = 'AI' | 'WITHOUT_AI';
export type FirstInterviewLevel = 'SOLID' | 'PARTIAL' | 'WEAK' | 'TO_CHECK' | 'NONE';
export type FirstInterviewAspect = 'SITUATION' | 'ROLE' | 'ACTION' | 'RESULT' | 'EXPLANATION' | 'LINK_TO_JOB' | 'DETAIL';

export interface FirstInterviewNote {
  criterion: string;
  level: FirstInterviewLevel;
  /** Passages mot pour mot des réponses. */
  evidence: { quote: string; shows: FirstInterviewAspect }[];
  missing: FirstInterviewAspect[];
}

export interface FirstInterviewNotes {
  criteria: FirstInterviewNote[];
  engine: string;
  preparedAt: string;
}

export interface FirstInterviewReview {
  /** 1 à 5 par critère. */
  ratings: Record<string, number>;
  comment: string | null;
  reviewedBy: string;
  reviewedAt: string;
}

export interface FirstInterviewSummary {
  applicationId: string;
  status: FirstInterviewStatus;
  mode: FirstInterviewMode | null;
  expired: boolean;
  expiresAt: string;
  completedAt: string | null;
  reviewed: boolean;
}

export interface FirstInterviewExchange {
  /** Rang de la question de l'entreprise. */
  question: number;
  text: string;
  followUp: boolean;
  answer: string;
  /** Un enregistrement peut être écouté. */
  recorded: boolean;
}

export interface TeamFirstInterview {
  applicationId: string;
  jobId: string;
  candidateId: string;
  jobTitle: string | null;
  status: FirstInterviewStatus;
  mode: FirstInterviewMode | null;
  expired: boolean;
  anonymous: boolean;
  expiresAt: string;
  completedAt: string | null;
  deleteAfter: string;
  questions: FirstInterviewQuestion[];
  /** Vide tant que l'entretien n'est pas terminé. */
  exchanges: FirstInterviewExchange[];
  notes: FirstInterviewNotes | null;
  notesPending: boolean;
  review: FirstInterviewReview | null;
}

/** Vue du candidat : jamais l'avis de l'entreprise. */
export interface MyFirstInterview {
  applicationId: string;
  jobId: string;
  jobTitle: string | null;
  status: FirstInterviewStatus;
  mode: FirstInterviewMode | null;
  /** Le candidat peut encore répondre. */
  open: boolean;
  expired: boolean;
  anonymous: boolean;
  expiresAt: string;
  /** Leur nombre ; leur texte arrive une fois l'entretien commencé. */
  questions: number;
  followUps: number;
  retentionDays: number;
  voiceConsent: boolean;
  /** Le candidat a retiré son accord : seul le formulaire sans IA reste. */
  withoutAiOnly: boolean;
  consentAt: string | null;
  completedAt: string | null;
  deleteAfter: string;
  current: { step: number; question: number; criterion: string; text: string; followUp: boolean } | null;
  form: FirstInterviewQuestion[] | null;
  exchanges: (FirstInterviewExchange & { step: number; answeredAt: string })[];
  notes: FirstInterviewNotes | null;
}
