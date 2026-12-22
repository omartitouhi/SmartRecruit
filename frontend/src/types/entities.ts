// Entités par service — DATA_MODEL.md §3. Un type TypeScript par entité exposée par
// l'API ; les champs jamais exposés (ex. passwordHash) sont volontairement absents.

import type {
  AccountStatus,
  Availability,
  CalendarConnectionStatus,
  CalendarProviderId,
  ApplicationStatus,
  ContractType,
  CvAnalysisStatus,
  EducationLevel,
  ExperienceLevel,
  FunnelStatus,
  InterviewMode,
  InterviewStatus,
  InvitationStatus,
  JobCategory,
  JobStatus,
  LanguageLevel,
  RecruitmentStage,
  Role,
  SkillLevel,
  WorkMode,
} from './enums';
import type { MatchScore } from './contracts';

// 3.1 auth-service
export interface Account {
  id: string;
  email: string;
  role: Role;
  status: AccountStatus;
  /** BE-AUTH-08 : false tant que le lien reçu à l'inscription n'a pas été ouvert (absent = vérifié). */
  emailVerified?: boolean;
  createdAt: string;
  updatedAt: string;
}

/** GET /auth/admin/gdpr/retention (BE-SEC-06) : purge automatique des candidats inactifs, en lecture seule. */
export interface GdprRetention {
  /** Mois sans connexion avant la suppression des données d'un candidat. */
  retentionMonths: number;
  /** Mois sans connexion avant l'e-mail d'avertissement. */
  warningMonths: number;
  /** Jours minimum entre l'avertissement et la suppression. */
  noticeDays: number;
  purgeEnabled: boolean;
  purgeCron: string;
}

// 3.2 user-service
export interface Experience {
  title: string;
  company: string;
  startDate: string;
  endDate: string | null;
  description: string;
}

export interface Education {
  degree: string;
  institution: string;
  year: number;
}

export interface CandidateProfile {
  id: string;
  firstName: string;
  lastName: string;
  /** Email de contact (visible par les recruteurs), pas forcément celui du compte. */
  email: string;
  phone: string | null;
  location: string | null;
  // En-tête du profil (BE-USER-09).
  headline?: string | null;
  about?: string | null;
  /** Lue avec le jeton, comme le CV ; change avec la photo. */
  photoUrl?: string | null;
  /** BE-USER-12 — `expired` est calculé par user-service. */
  certifications?: (Certification & { expired?: boolean })[];
  /** BE-USER-14 — 10 au plus, comme les centres d'intérêt. */
  softSkills?: string[];
  interests?: string[];
  /** BE-USER-15 — connue du candidat seulement ; null dans la vue recruteur. */
  visibility?: CandidateProfileVisibility | null;
  /** Compétences avec niveau et années (BE-USER-10) ; level null = « à confirmer ». */
  skills: CandidateSkill[];
  experiences: Experience[];
  education: Education[];
  /** Langues avec leur niveau CECRL (BE-USER-11). */
  languages: CandidateLanguage[];
  cvUrl: string | null;
  cvParsedAt: string | null;
  /** Remplace l'ancienne heuristique « cvUrl sans cvParsedAt ». */
  cvAnalysisStatus: CvAnalysisStatus;
  /** Ce que recherche le candidat et sa disponibilité (BE-USER-13) ; toujours renvoyé par user-service. */
  preferences?: CandidatePreferences;
  createdAt: string;
  updatedAt: string;
  deleted: false;
}

/** Certification du profil (BE-USER-12), dates `YYYY-MM-DD`. */
export interface Certification {
  name: string;
  issuer: string;
  issuedAt: string;
  /** Dernier jour de validité ; null si elle n'expire pas. */
  expiresAt: string | null;
  /** https uniquement. */
  credentialUrl: string | null;
}

/** Champs montrés aux recruteurs (BE-USER-15), corps de PUT /users/candidates/me/visibility ; true = visible. */
export interface CandidateProfileVisibility {
  phone: boolean;
  location: boolean;
  expectedSalary: boolean;
  /** Trouvable dans la CVthèque sans avoir postulé (BE-USER-06) ; false tant que le candidat n'a pas accepté. */
  searchable: boolean;
}

/** Résultat de la CVthèque (BE-USER-06), sans coordonnées : elles se lisent sur le profil, consultation auditée. */
export interface CandidateSearchResult {
  id: string;
  firstName: string;
  lastName: string;
  headline: string | null;
  location: string | null;
  photoUrl: string | null;
  skills: CandidateSkill[];
  targetTitles: string[];
  availability: Availability | null;
}

/** Compétence du profil (BE-USER-10). */
export interface CandidateSkill {
  name: string;
  level: SkillLevel | null;
  /** Années de pratique, 0 à 50. */
  years: number | null;
}

/** Langue parlée (BE-USER-11). */
export interface CandidateLanguage {
  language: string;
  level: LanguageLevel | null;
}

/** Préférences de poste et disponibilité (BE-USER-13), corps de PUT /users/candidates/me/preferences. */
export interface CandidatePreferences {
  targetTitles: string[];
  contractTypes: ContractType[];
  /** Salaire brut mensuel attendu, en TND (même unité que les offres). */
  expectedSalary: number | null;
  /** Modes de travail acceptés. */
  remote: WorkMode[];
  locations: string[];
  willingToRelocate: boolean;
  /** null tant que le candidat ne l'a pas indiquée. */
  availability: Availability | null;
  /** `YYYY-MM-DD`. */
  availableFrom: string | null;
  noticePeriodWeeks: number | null;
}

/** Profil personnel d'un recruteur (BE-COMP-08). `phone` vaut null pour un candidat qui le consulte. */
export interface RecruiterProfile {
  id: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  jobTitle: string | null;
  phone: string | null;
  linkedinUrl: string | null;
  bio: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Réponse renvoyée à la place d'un profil après exercice du droit à l'oubli (BE-USER-04). */
export interface DeletedCandidate {
  id: string;
  deleted: true;
}

/** Profil tel que vu par un recruteur ou un admin : il peut avoir été supprimé. */
export type CandidateView = CandidateProfile | DeletedCandidate;

export interface Company {
  id: string;
  name: string;
  sector: string;
  description: string;
  logoUrl: string | null;
  /** BE-COMP-14 — 20 au plus ; affichés sur les offres qui n'ont pas les leurs. */
  benefits?: string[];
  /** Même règle que `logoUrl` ; image de secours des offres sans couverture. */
  bannerUrl?: string | null;
  // Page entreprise : champs absents ou vides sur une entreprise antérieure.
  /** BE-COMP-11 — slogan, 150 caractères au plus. */
  tagline?: string | null;
  /** `#rrggbb` en minuscules ; à passer par lib/brandColor.ts avant affichage. */
  brandColor?: string | null;
  /** BE-COMP-12 — « En bref ». */
  size?: CompanySize | null;
  foundedYear?: number | null;
  website?: string | null;
  socialLinks?: Partial<Record<SocialNetwork, string>>;
  /** BE-COMP-13 — lieux proposés dans le formulaire d'offre. */
  sites?: CompanySite[];
  /** BE-COMP-15 — 10 au plus, dans l'ordre choisi. */
  photos?: CompanyPhoto[];
  /** YouTube ou Vimeo. */
  videoUrl?: string | null;
  values?: string[];
  testimonials?: CompanyTestimonial[];
  /** BE-COMP-16 — 30 au plus, au nom du catalogue de compétences. */
  technologies?: string[];
  members: string[];
}

export type CompanySize = '1-10' | '11-50' | '51-200' | '201-1000' | '1000+';
export type SocialNetwork = 'linkedin' | 'facebook' | 'instagram' | 'x' | 'youtube' | 'github';

export interface CompanySite {
  id: string;
  name: string;
  address: string;
  city: string;
}

/** `url` se lit sans jeton : utilisable dans une balise img. */
export interface CompanyPhoto {
  id: string;
  url: string;
}

export interface CompanyTestimonial {
  name: string;
  jobTitle: string;
  text: string;
}

/** Vue d'une entreprise par un tiers (GET /users/companies/{id}) : sans la liste des membres. */
export type CompanyPublic = Omit<Company, 'members'>;

/** Invitation d'un recruteur dans une entreprise ; le jeton n'est jamais renvoyé par l'API. */
export interface Invitation {
  id: string;
  email: string;
  status: InvitationStatus;
  expiresAt: string;
  createdAt?: string;
}

// 3.3 job-service
/**
 * Compétence d'une offre (BE-JOB-18) : obligatoire ou souhaitée, poids 1 à 5 (3 par défaut),
 * niveau minimum facultatif 1 à 5 (notions → expert). Les offres antérieures lisent obligatoire, poids 3.
 */
export interface JobSkill {
  name: string;
  mandatory: boolean;
  weight: number;
  minLevel?: number | null;
}

/** Langue demandée par une offre, avec son niveau minimum (BE-JOB-20). */
export interface JobLanguage {
  language: string;
  minLevel: LanguageLevel;
}

/** Étape du recrutement annoncée par une offre (BE-JOB-22) ; `stage` relie l'étape au statut d'une candidature. */
export interface RecruitmentStep {
  name: string;
  /** Texte libre : « 45 min », « sous 5 jours ». */
  duration: string | null;
  stage: RecruitmentStage;
}

/** En requête, sans `stage` : la première étape vaut IN_REVIEW, la dernière ACCEPTED, les autres INTERVIEW. */
export type RecruitmentStepRequest = Omit<RecruitmentStep, 'stage'> & { stage?: RecruitmentStage };

export interface Job {
  id: string;
  companyId: string;
  title: string;
  /** Concaténation des sections, gardée pour compatibilité (BE-JOB-17). */
  description: string;
  /** BE-JOB-17 — jamais vide : une offre antérieure y expose sa description. */
  missions: string;
  /** « Profil recherché », facultatif. */
  profile?: string | null;
  /** « Ce que nous offrons », facultatif. */
  offer?: string | null;
  requiredSkills: JobSkill[];
  experienceLevel: ExperienceLevel;
  contractType: ContractType;
  location: string;
  /** BE-COMP-13 — site de l'entreprise dont vient le lieu ; null pour un lieu saisi. */
  siteId?: string | null;
  status: JobStatus;
  publishedAt: string | null;
  updatedAt: string;
  /** Motif de modération, visible du propriétaire et de l'admin seulement. */
  moderationReason: string | null;
  /** EXT-JOB-01 — jamais null dans les réponses (ON_SITE par défaut). */
  workMode: WorkMode;
  /** Salaire brut mensuel en TND. */
  salaryMin: number | null;
  salaryMax: number | null;
  /** Dernier jour pour postuler, `YYYY-MM-DD` (inclus, UTC) ; l'offre est clôturée le lendemain. */
  applicationDeadline: string | null;
  /** Nombre de postes, 1 par défaut. */
  positions: number;
  // Offre enrichie : champs absents ou vides sur une offre antérieure.
  /** BE-JOB-20 — 10 au plus. */
  requiredLanguages?: JobLanguage[];
  minEducation?: EducationLevel | null;
  /** BE-JOB-21 — prise de poste, `YYYY-MM-DD`. */
  startDate?: string | null;
  /** 1 à 60 mois, seulement pour un contrat de FIXED_TERM_CONTRACTS. */
  durationMonths?: number | null;
  category?: JobCategory | null;
  /** 5 au plus, 30 caractères chacun. */
  tags?: string[];
  /** BE-JOB-23 — avantages propres à l'offre ; vide = ceux de l'entreprise. */
  benefits?: string[];
  /** BE-JOB-24 — lecture seule : `/api/v1/jobs/{id}/cover?v=…`, à charger avec le jeton ; null sans image. */
  coverUrl?: string | null;
  /** BE-JOB-22 — 6 au plus, dans l'ordre. */
  recruitmentSteps?: RecruitmentStep[];
}

// 3.4 application-service
export interface StatusHistoryEntry {
  status: ApplicationStatus;
  changedAt: string;
  changedBy: string;
  /** Explication adressée au candidat par le recruteur (EXT-APP-01). */
  message?: string | null;
}

/** Créneau proposé au candidat (BE-INT-01) ; il le confirme par son `id` (BE-INT-02). */
export interface InterviewSlot {
  id: string;
  startsAt: string;
}

/**
 * Entretien (EXT-APP-02, BE-INT-01/02). `location` = adresse ou lien de visio. `scheduledAt` est null tant que le
 * candidat n'a pas confirmé un des `slots` ; un entretien planifié avant les créneaux n'a pas de `status` et compte
 * comme confirmé (voir `interviewState`).
 */
export interface Interview {
  scheduledAt: string | null;
  durationMinutes: number;
  mode: InterviewMode;
  location: string | null;
  status?: InterviewStatus | null;
  slots?: InterviewSlot[] | null;
  proposedBy?: string | null;
}

/** Créneaux proposés par le recruteur (BE-INT-01) : 1 à 5 instants futurs, même durée, format et lieu. */
export interface InterviewProposalRequest {
  slots: string[];
  durationMinutes?: number;
  mode: InterviewMode;
  location?: string | null;
}

/** Corps de planification d'un entretien ; `durationMinutes` vaut 60 par défaut. */
export interface InterviewRequest {
  scheduledAt: string;
  durationMinutes?: number;
  mode: InterviewMode;
  location?: string | null;
}

/** GET /applications/interviews/upcoming (recruteur). */
export interface UpcomingInterview {
  scheduledAt: string;
  durationMinutes: number;
  mode: InterviewMode;
  location: string | null;
  applicationId: string;
  jobId: string;
  candidateId: string;
}

/** Note interne d'équipe sur une candidature (EXT-APP-03), jamais visible du candidat. */
export interface ApplicationNote {
  id: string;
  applicationId: string;
  authorId: string;
  content: string;
  rating: number | null;
  createdAt: string;
}

/** Critères de la grille d'évaluation d'entretien (BE-INT-03), notés de 1 à 5. */
export type InterviewCriterion = 'TECHNICAL_SKILLS' | 'COMMUNICATION' | 'MOTIVATION' | 'CULTURE_FIT';

export type EvaluationRecommendation = 'FAVORABLE' | 'RESERVE' | 'DEFAVORABLE';

/** Corps de PUT /applications/{id}/evaluations/me : chaque critère noté, avis (1..2000) et recommandation. */
export interface EvaluationRequest {
  scores: Record<InterviewCriterion, number>;
  opinion: string;
  recommendation: EvaluationRecommendation;
}

/** Évaluation d'entretien d'un recruteur (une par recruteur et candidature), jamais visible du candidat. */
export interface InterviewEvaluation extends EvaluationRequest {
  id: string;
  applicationId: string;
  authorId: string;
  createdAt: string;
  updatedAt: string;
}

/** Synthèse de l'équipe (BE-INT-03) : moyennes à 1 décimale, null sans évaluation. */
export interface EvaluationSummary {
  applicationId: string;
  count: number;
  criteria: { key: InterviewCriterion; label: string; average: number | null }[];
  overallAverage: number | null;
  recommendations: Record<EvaluationRecommendation, number>;
  /** De la plus ancienne à la plus récente. */
  evaluations: InterviewEvaluation[];
}

export interface Application {
  id: string;
  jobId: string;
  candidateId: string;
  status: ApplicationStatus;
  matchScore: MatchScore | null;
  appliedAt: string;
  statusHistory: StatusHistoryEntry[];
  /** Lettre de motivation facultative (EXT-APP-01). */
  coverLetter: string | null;
  interview: Interview | null;
  /** Vue recruteur/admin seulement : null pour le candidat (EXT-APP-03). */
  notesCount: number | null;
  averageRating: number | null;
}

// 3.5 dashboard-service
/** Actions journalisées — API_CONTRACTS.md §5. */
export const AUDIT_ACTIONS = [
  'CV_VIEWED',
  'PROFILE_VIEWED',
  'APPLICATION_STATUS_CHANGED',
  'USER_STATUS_CHANGED',
  'JOB_MODERATED',
  'INTERVIEW_SCHEDULED',
  'PERSONAL_DATA_EXPORTED',
  'ACCOUNT_PURGED_INACTIVE',
  'COMPANY_REVIEW_PUBLISHED',
  'COMPANY_REVIEW_HIDDEN',
] as const;

/** Candidatures par statut, hors retirées : l'entonnoir (EXT-DASH-01). */
export type ApplicationsByStatus = Record<FunnelStatus, number>;

/** GET /dashboard/stats/global. Une source indisponible donne null (ou 0 pour un compteur). */
export interface GlobalStats {
  activeJobs: number;
  totalApplications: number;
  totalUsers: number;
  usersByRole: Record<Role, number>;
  averageMatchScore: number | null;
  applicationsByStatus: ApplicationsByStatus | null;
  /** Jours entre la candidature et la décision (acceptée ou non retenue), en moyenne. */
  averageDecisionDays: number | null;
  /** Offres publiées dont la date limite tombe dans les 7 jours. */
  jobsClosingSoon: number | null;
}

/** GET /dashboard/stats/company/{id}. `acceptanceRate` : part des candidatures décidées qui sont acceptées (0 à 1). */
export interface CompanyStats {
  publishedJobs: number;
  applicationsReceived: number;
  acceptedApplications: number;
  acceptanceRate: number | null;
  applicationsByStatus: ApplicationsByStatus | null;
  averageDecisionDays: number | null;
  upcomingInterviews: number | null;
  jobsClosingSoon: number | null;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  timestamp: string;
}

/** Agenda d'un recruteur pour un fournisseur — GET /api/v1/calendar/connections (BE-INT-04). Jamais de jeton. */
export interface CalendarConnection {
  provider: CalendarProviderId;
  label: string;
  /** false : le serveur n'a pas de client OAuth pour ce fournisseur (status UNAVAILABLE). */
  configured: boolean;
  status: CalendarConnectionStatus;
  /** Adresse du compte connecté, quand le fournisseur la donne. */
  accountEmail: string | null;
  connectedAt: string | null;
}
