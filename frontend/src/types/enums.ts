// Mirrors docs/DATA_MODEL.md §2. Keep these union types in sync
// with the Java enums (backend) and the Python Enum/Literal types (ai-service).

export type Role = 'CANDIDATE' | 'RECRUITER' | 'ADMIN';

export type AccountStatus = 'ACTIVE' | 'DISABLED' | 'DELETED';

/** Avancement de l'analyse IA du CV (user-service, API_CONTRACTS.md §1). */
export type CvAnalysisStatus = 'NONE' | 'PENDING' | 'DONE' | 'FAILED';

/** Disponibilité d'un candidat, visible des recruteurs (BE-USER-13). */
export type Availability = 'ACTIVE' | 'OPEN' | 'NOT_AVAILABLE';

/** Niveau déclaré d'une compétence du candidat (BE-USER-10) ; null = « à confirmer ». */
export type SkillLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'EXPERT';

/** Niveau CECRL d'une langue (BE-USER-11) ; NATIVE = langue maternelle. */
export type LanguageLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | 'NATIVE';

/** Diplôme minimum demandé par une offre (BE-JOB-20) : bac, puis bac+2, +3, +5, +8. */
export type EducationLevel = 'BAC' | 'BAC_2' | 'BAC_3' | 'BAC_5' | 'BAC_8';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'EXPIRED';

export type JobStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED' | 'MODERATED';

// Transitions de statut d'une offre voulues par le recruteur — API_CONTRACTS.md §2. MODERATED n'en a aucune.
export const JOB_STATUS_TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  DRAFT: ['PUBLISHED'],
  PUBLISHED: ['CLOSED'],
  CLOSED: ['PUBLISHED'],
  MODERATED: [],
};

export type ContractType = 'CDI' | 'CDD' | 'STAGE' | 'ALTERNANCE' | 'FREELANCE';

/** Contrats à durée déterminée, stages et alternances : les seuls à accepter `durationMonths` (BE-JOB-21). */
export const FIXED_TERM_CONTRACTS: ContractType[] = ['CDD', 'STAGE', 'ALTERNANCE'];

export type ExperienceLevel = 'JUNIOR' | 'INTERMEDIATE' | 'SENIOR' | 'LEAD';

/** Présentiel, hybride ou télétravail (EXT-JOB-01, API_CONTRACTS.md §7.1). */
/** Domaine d'une offre (BE-JOB-23). */
export type JobCategory =
  | 'IT'
  | 'DATA'
  | 'DESIGN'
  | 'MARKETING'
  | 'SALES'
  | 'FINANCE'
  | 'HR'
  | 'LEGAL'
  | 'ENGINEERING'
  | 'PRODUCTION'
  | 'LOGISTICS'
  | 'HEALTH'
  | 'EDUCATION'
  | 'CUSTOMER_SERVICE'
  | 'ADMINISTRATION'
  | 'OTHER';

export type WorkMode = 'ON_SITE' | 'HYBRID' | 'REMOTE';

/** Format d'un entretien planifié (EXT-APP-02, API_CONTRACTS.md §7.3). */
export type InterviewMode = 'VIDEO' | 'ON_SITE' | 'PHONE';

/** Nature d'un entretien (BE-INT-05). */
export type InterviewType = 'HR' | 'TECHNICAL' | 'MANAGER' | 'OTHER';

/** Créneaux proposés, créneau confirmé par le candidat, ou entretien annulé (BE-INT-01/02, API_CONTRACTS.md §7.3). */
export type InterviewStatus = 'PROPOSED' | 'CONFIRMED' | 'CANCELLED';

export type ApplicationStatus =
  | 'RECEIVED'
  | 'IN_REVIEW'
  | 'INTERVIEW'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'WITHDRAWN';

/** Motif d'un refus (BE-APP-08). */
export type RejectionReason = 'SKILLS' | 'EXPERIENCE' | 'POSITION_FILLED' | 'OTHER';

/** Statut de candidature qu'une étape de recrutement représente (BE-JOB-22). */
export type RecruitmentStage = 'IN_REVIEW' | 'INTERVIEW' | 'ACCEPTED';

/** Statut qu'une étape du pipeline détaille (BE-PIPE-01). */
export type StagePhase = 'IN_REVIEW' | 'INTERVIEW';

/** Événements qui font avancer une candidature d'eux-mêmes (BE-PIPE-04). */
export type PipelineTrigger = 'SCREENING_PASSED' | 'TEST_PASSED';

// Transitions autorisées pour ApplicationStatus — DATA_MODEL.md §2 (BE-APP-04, BE-PIPE-02).
export const APPLICATION_STATUS_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  RECEIVED: ['IN_REVIEW', 'INTERVIEW', 'REJECTED', 'WITHDRAWN'],
  IN_REVIEW: ['INTERVIEW', 'REJECTED', 'WITHDRAWN'],
  INTERVIEW: ['ACCEPTED', 'REJECTED'],
  ACCEPTED: [],
  REJECTED: [],
  WITHDRAWN: [],
};

/** Statuts suivis par l'entonnoir de recrutement (EXT-DASH-01) : tout sauf WITHDRAWN. */
export const FUNNEL_STATUSES = ['RECEIVED', 'IN_REVIEW', 'INTERVIEW', 'ACCEPTED', 'REJECTED'] as const;
export type FunnelStatus = (typeof FUNNEL_STATUSES)[number];

/** Agendas externes synchronisés avec les entretiens (BE-INT-04). */
export type CalendarProviderId = 'google' | 'outlook';

/**
 * BE-INT-04 — CONNECTED / NEEDS_RECONNECT : connexion enregistrée (la seconde après un refus du fournisseur) ;
 * DISCONNECTED : rien de connecté ; UNAVAILABLE : fournisseur non configuré sur le serveur.
 */
export type CalendarConnectionStatus = 'CONNECTED' | 'NEEDS_RECONNECT' | 'DISCONNECTED' | 'UNAVAILABLE';
