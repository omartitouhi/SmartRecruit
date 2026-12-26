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
  InterviewType,
  InvitationStatus,
  JobCategory,
  JobStatus,
  LanguageLevel,
  PipelineTrigger,
  RecruitmentStage,
  RejectionReason,
  Role,
  SkillLevel,
  StagePhase,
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

/** BE-AUTH-09. */
export interface TwoFactorStatus {
  enabled: boolean;
  backupCodesLeft: number;
}

export interface TwoFactorSetup {
  secret: string;
  otpauthUrl: string;
}

/** Appareil connecté (BE-AUTH-10) ; `ip` est partielle. */
export interface Session {
  id: string;
  userAgent: string | null;
  ip: string | null;
  startedAt: string;
  lastSeenAt: string;
  current: boolean;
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
  /** Pourquoi le fichier n'a pas pu être lu (AI-CV-05) ; connu du candidat seulement. */
  cvAnalysisError?: string | null;
  /** Ce que recherche le candidat et sa disponibilité (BE-USER-13) ; toujours renvoyé par user-service. */
  preferences?: CandidatePreferences;
  createdAt: string;
  updatedAt: string;
  /** BE-APP-09 — vue recruteur sans identité : nom, email, formation et textes libres sont vides. */
  anonymous?: boolean;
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
  /** Recherche libre (AI-SEARCH-01) : pourquoi ce profil ressemble à la description ; absent sinon. */
  match?: { score: number; reason: string } | null;
}

/** Corps de création ou de modification d'un événement (BE-EVT-01) ; un lieu ou un lien est requis. */
export interface RecruitmentEventInput {
  title: string;
  description: string | null;
  startsAt: string;
  location: string | null;
  onlineUrl: string | null;
  capacity: number;
  jobIds: string[];
}

export type EventPlace = 'REGISTERED' | 'WAITING';

/** `onlineUrl` : null pour un candidat sans place ; `myPlace` : null côté recruteur. */
export interface RecruitmentEvent extends RecruitmentEventInput {
  id: string;
  companyId: string;
  companyName: string;
  online: boolean;
  cancelled: boolean;
  registered: number;
  waiting: number;
  myPlace: EventPlace | null;
}

export interface EventRegistration {
  /** null pour un candidat encore anonyme. */
  candidateId: string | null;
  /** null quand le compte n'existe plus. */
  candidateName: string | null;
  /** Recrutement anonyme (BE-APP-09) : ni nom ni identifiant. */
  anonymous: boolean;
  registeredAt: string;
  place: EventPlace;
}

export type PortfolioSection = 'LOCATION' | 'ABOUT' | 'SKILLS' | 'EXPERIENCES' | 'EDUCATION' | 'LANGUAGES' | 'CERTIFICATIONS';

export interface PortfolioProject {
  title: string;
  description: string | null;
  url: string | null;
  technologies: string[];
}

/** Page partageable du candidat (BE-USER-07) ; `sections` : parties du profil montrées aux visiteurs. */
export interface Portfolio {
  slug: string;
  published: boolean;
  githubUrl: string | null;
  linkedinUrl: string | null;
  websiteUrl: string | null;
  projects: PortfolioProject[];
  sections: PortfolioSection[];
}

/** GET /users/portfolios/{slug}, sans compte ; une partie non partagée vaut null. */
export interface PublicPortfolio extends Omit<Portfolio, 'published' | 'sections'> {
  firstName: string;
  lastName: string;
  headline: string | null;
  location: string | null;
  about: string | null;
  skills: string[] | null;
  experiences: Experience[] | null;
  education: Education[] | null;
  languages: CandidateLanguage[] | null;
  certifications: Certification[] | null;
}

/** Modèles du CV généré (BE-USER-08). */
export type ResumeTemplate = 'classique' | 'moderne' | 'compact';

/** Compétence du profil (BE-USER-10). */
export interface CandidateSkill {
  name: string;
  level: SkillLevel | null;
  /** Années de pratique, 0 à 50. */
  years: number | null;
}

/** Badge obtenu à un test technique (BE-JOB-12) ; expiré après 2 ans. */
export interface SkillBadge {
  id: string;
  skill: string;
  level: string;
  score: number;
  awardedAt: string;
  expired: boolean;
}

/** Message d'une candidature (BE-MSG-01) ; `senderId` est null pour le candidat quand l'entreprise a écrit. */
export interface ThreadMessage {
  id: string;
  senderId: string | null;
  fromCandidate: boolean;
  content: string;
  sentAt: string;
}

export interface MessageThread {
  /** Faux si la candidature est retirée ou refusée : lecture seule. */
  open: boolean;
  messages: ThreadMessage[];
}

/** Modèle de message de l'entreprise (BE-COMP-04) ; variables {prenom} et {offre}. */
export interface MessageTemplate {
  id: string;
  name: string;
  content: string;
  updatedAt: string;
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
  /** BE-COMP-04 — propriétaires ; vide = tous les membres (entreprise antérieure). */
  owners?: string[];
  /** BE-JOB-15 — l'offre d'un simple membre attend la validation d'un propriétaire. */
  jobApprovalRequired?: boolean;
  /** BE-SUB-01 — absent = offre gratuite. */
  plan?: SubscriptionPlan;
  planSince?: string | null;
  /** BE-COMP-17 — adresse du site carrières, `/careers/<slug>`. */
  slug?: string;
}

/** Candidature d'un compte dont l'email n'est pas encore vérifié : elle part à la vérification (BE-APP-11). */
export interface PendingApplication {
  jobId: string;
  createdAt: string;
}

export type SubscriptionPlan = 'FREE' | 'PREMIUM';

/** GET /jobs/quota ; `limit` null = sans limite. */
export interface JobQuota {
  plan: SubscriptionPlan;
  activeOffers: number;
  limit: number | null;
}

/** Clé de l'API publique (BE-API-01) ; `key` seulement dans la réponse à sa création. */
export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  key: string | null;
}

/** BE-API-02 ; `secret` seulement à l'enregistrement de l'adresse. */
export interface Webhook {
  url: string;
  createdAt: string;
  secret: string | null;
}

export interface WebhookDelivery {
  id: string;
  event: string;
  status: 'PENDING' | 'DELIVERED' | 'FAILED';
  attempts: number;
  lastResult: string | null;
  createdAt: string;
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
  /** BE-APP-09 — recrutement anonyme : identité masquée jusqu'à l'entretien. */
  anonymous?: boolean;
  /** BE-JOB-09 — 5 au plus ; `expectedAnswer` n'est donné qu'à l'entreprise. */
  screeningQuestions?: ScreeningQuestion[];
  /** BE-JOB-16 — recruteur à contacter, voir `recruitersApi.get`. */
  contactRecruiterId?: string | null;
  /** BE-JOB-14 — publication prévue d'un brouillon (instant ISO). */
  publishAt?: string | null;
  /** BE-JOB-15 — le brouillon attend la validation d'un propriétaire de l'entreprise. */
  pendingApproval?: boolean;
  /** BE-JOB-15 — motif du dernier refus, pour l'entreprise. */
  approvalRefusal?: string | null;
}

/** Question de présélection (BE-JOB-09). `expectedAnswer` : YES, NO ou un des choix ; jamais pour TEXT. */
export interface ScreeningQuestion {
  id: string;
  text: string;
  type: 'YES_NO' | 'CHOICE' | 'TEXT';
  options: string[];
  required: boolean;
  expectedAnswer: string | null;
}

/** Recherche enregistrée d'un candidat (BE-JOB-07) : un email à chaque nouvelle offre qui correspond. */
export interface JobAlert {
  id: string;
  name: string | null;
  keyword: string | null;
  location: string | null;
  skills: string[];
  contractType: ContractType | null;
  experienceLevel: ExperienceLevel | null;
  createdAt: string;
}

/** Modèle d'offre partagé par l'entreprise (BE-JOB-13) ; `offer` est une copie figée. */
export interface JobTemplate {
  id: string;
  name: string;
  offer: Job;
  createdAt: string;
}

/** Test technique d'une offre vu par l'entreprise (BE-JOB-11) ; `correct` = index de la bonne réponse. */
export interface TechnicalTest {
  durationMinutes: number;
  /** Note minimale, en pourcentage. */
  passScore: number;
  /** Compétence prouvée par le test (BE-JOB-12). */
  skill: string | null;
  questions: { text: string; options: string[]; correct: number }[];
  /** BE-CODE-02 ; absents d'un test sans code. */
  exercises?: ExerciseDefinition[];
}

export type CodeLanguage = 'PYTHON' | 'JAVASCRIPT' | 'PHP' | 'SQL';

/** Exercice de code écrit par l'entreprise ; seuls les cas cachés comptent dans la note. */
export interface ExerciseDefinition {
  title: string;
  statement: string;
  points: number;
  languages: CodeLanguage[];
  starters: Partial<Record<CodeLanguage, string>>;
  cases: { input: string; expected: string; hidden: boolean }[];
}

/** Le même exercice, tel que le candidat le reçoit. */
export interface OpenExercise {
  id: string;
  title: string;
  statement: string;
  points: number;
  languages: CodeLanguage[];
  starters: Partial<Record<CodeLanguage, string>>;
  examples: { input: string; expected: string }[];
  hiddenCount: number;
}

export interface CodeAnswer {
  exerciseId: string;
  language: CodeLanguage;
  code: string;
}

export type RunStatus = 'OK' | 'ERROR' | 'TIMEOUT' | 'MEMORY_LIMIT' | 'OUTPUT_LIMIT';

export interface RunResult {
  status: RunStatus;
  stdout: string;
  stderr: string;
  durationMs: number;
}

/** `passed` null : aucun résultat attendu auquel comparer. */
export interface RunOutcome extends RunResult {
  passed: boolean | null;
}

/** Code rendu par un candidat (BE-CODE-03) ; `language` et `code` null quand il a laissé l'exercice. */
export interface ReviewedExercise {
  exerciseId: string;
  title: string;
  points: number;
  language: CodeLanguage | null;
  code: string | null;
  cases: { input: string; expected: string; verdict: 'PASSED' | 'WRONG' | Exclude<RunStatus, 'OK'>; output: string; durationMs: number }[];
}

export type TestState = 'NOT_STARTED' | 'IN_PROGRESS' | 'GRADING' | 'SUBMITTED' | 'EXPIRED';

/** Le test d'une offre, côté candidat. */
export interface MyTest {
  jobId: string;
  durationMinutes: number;
  questionCount: number;
  exerciseCount?: number;
  passScore: number;
  state: TestState;
  expiresAt: string | null;
  score: number | null;
}

/** Test démarré : les questions sans leur bonne réponse. */
export interface RunningTest {
  jobId: string;
  expiresAt: string;
  questions: { id: string; text: string; options: string[] }[];
  exercises?: OpenExercise[];
}

/** Résultat d'un candidat, pour l'entreprise. */
export interface TestResult {
  candidateId: string;
  state: TestState;
  score: number | null;
  passed: boolean;
  submittedAt: string | null;
  /** Du code a été rendu : à lire avec `testsApi.submissions`. */
  hasCode?: boolean;
}

// 3.4 application-service
export interface StatusHistoryEntry {
  status: ApplicationStatus;
  changedAt: string;
  /** null quand une règle du pipeline a déplacé la candidature (BE-PIPE-04). */
  changedBy: string | null;
  /** Étape du pipeline (BE-PIPE-02), pour l'entreprise seulement. */
  stageName?: string | null;
  /** Explication adressée au candidat par le recruteur (EXT-APP-01). */
  message?: string | null;
  /** BE-APP-08 — seulement sur une entrée REJECTED. */
  rejectionReason?: RejectionReason | null;
  /** Compétences de l'offre absentes du profil, avec le motif SKILLS. */
  missingSkills?: string[] | null;
}

/** Créneau proposé au candidat (BE-INT-01) ; il le confirme par son `id` (BE-INT-02). */
export interface InterviewSlot {
  id: string;
  startsAt: string;
}

/**
 * Entretien (EXT-APP-02, BE-INT-01/02). `location` = adresse, ou lien d'une visio externe ; en
 * visio sans lien, l'entretien a lieu dans SmartRecruit (`heldInApp`). `scheduledAt` est null tant que le
 * candidat n'a pas confirmé un des `slots` ; un entretien planifié avant les créneaux n'a pas de `status` et compte
 * comme confirmé (voir `interviewState`).
 */
export interface Interview {
  scheduledAt: string | null;
  durationMinutes: number;
  mode: InterviewMode;
  type?: InterviewType | null;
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
  type?: InterviewType | null;
  location?: string | null;
}

/** Corps de planification d'un entretien ; `durationMinutes` vaut 60 par défaut. */
export interface InterviewRequest {
  scheduledAt: string;
  durationMinutes?: number;
  mode: InterviewMode;
  type?: InterviewType | null;
  location?: string | null;
}

/** GET /applications/interviews/upcoming (recruteur). */
export interface UpcomingInterview {
  scheduledAt: string;
  durationMinutes: number;
  mode: InterviewMode;
  type?: InterviewType | null;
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

/** Critères de la grille d'évaluation par défaut (BE-INT-03), notés de 1 à 5 ; une étape peut avoir les siens (BE-PIPE-03). */
export type InterviewCriterion = 'TECHNICAL_SKILLS' | 'COMMUNICATION' | 'MOTIVATION' | 'CULTURE_FIT';

export type EvaluationRecommendation = 'FAVORABLE' | 'RESERVE' | 'DEFAVORABLE';

/** Corps de PUT /applications/{id}/evaluations/me : chaque critère noté, avis (1..2000) et recommandation. */
export interface EvaluationRequest {
  /** Par critère de l'étape : clé de la grille par défaut, ou libellé d'un critère propre à l'étape. */
  scores: Record<string, number>;
  opinion: string;
  recommendation: EvaluationRecommendation;
}

/** Évaluation d'entretien d'un recruteur (une par recruteur et candidature), jamais visible du candidat. */
export interface InterviewEvaluation extends EvaluationRequest {
  id: string;
  applicationId: string;
  authorId: string;
  /** Tour d'entretiens évalué (BE-PIPE-03), 1 par défaut. */
  round?: number;
  createdAt: string;
  updatedAt: string;
}

/** Synthèse de l'équipe (BE-INT-03) : moyennes à 1 décimale, null sans évaluation. */
export interface EvaluationSummary {
  applicationId: string;
  count: number;
  round?: number;
  /** `current` faux : critère noté avant un changement de la grille, ou lors d'un tour précédent. */
  criteria: { key: string; label: string; average: number | null; current?: boolean }[];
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
  /** BE-APP-09 — vrai tant que l'identité du candidat est masquée au recruteur (lettre comprise). */
  anonymous?: boolean;
  /** BE-JOB-09 — réponses de présélection ; `matches` n'est donné qu'à l'entreprise. */
  screeningAnswers?: ScreeningAnswer[];
  /** BE-JOB-09 — vue entreprise : une réponse au moins n'est pas celle attendue. */
  outOfCriteria?: boolean | null;
  /** BE-APP-10 — vue entreprise : recruteur qui a coopté le candidat. */
  referredBy?: string | null;
  /** BE-PIPE-02 — étape du pipeline, vue entreprise ; null : la première de son statut. */
  stageId?: string | null;
  /** BE-PIPE-03 — tour d'entretiens en cours, à partir de 1. */
  interviewRound?: number;
  pastInterviews?: PastInterview[];
  /** Données de démonstration seulement : l'API ne donne l'origine que dans les statistiques. */
  source?: ApplicationSource;
}

/** Entretien d'un tour précédent (BE-PIPE-03) ; `stageName` n'est donné qu'à l'entreprise. */
export interface PastInterview {
  round: number;
  stageName: string | null;
  scheduledAt: string;
  durationMinutes: number | null;
  mode: InterviewMode;
  type: InterviewType | null;
}

/** Étape du pipeline d'une offre (BE-PIPE-01) : elle détaille le statut IN_REVIEW ou INTERVIEW. */
export interface PipelineStage {
  id: string;
  name: string;
  phase: StagePhase;
  /** Grille d'évaluation de l'étape, 8 au plus ; vide : la grille par défaut. */
  criteria: string[];
  /** Membres de l'entreprise prévenus quand une candidature arrive, 10 au plus. */
  interviewers: string[];
}

/** Règle du pipeline (BE-PIPE-04) : elle ne fait qu'avancer vers une étape, jamais accepter ni refuser. */
export interface PipelineRule {
  trigger: PipelineTrigger;
  targetStageId: string;
  /** Envoyé au candidat ; `{prenom}` et `{offre}` sont remplacés. */
  message: string | null;
}

/** GET /applications/pipelines/… ; `source` : l'offre elle-même, l'entreprise, ou les deux étapes standard. */
export interface Pipeline {
  companyId: string;
  jobId: string | null;
  source: 'JOB' | 'COMPANY' | 'STANDARD';
  stages: PipelineStage[];
  rules: PipelineRule[];
}

export interface ScreeningAnswer {
  questionId: string;
  question: string;
  /** YES, NO, un choix ou un texte ; null sans réponse. */
  answer: string | null;
  matches: boolean | null;
}

/** Cooptation d'une personne pour une offre (BE-APP-10). */
export interface Referral {
  id: string;
  jobId: string;
  email: string;
  referrerId: string;
  createdAt: string;
}

/** Notifications qu'un recruteur peut couper (BE-COMP-10). */
export const RECRUITER_EVENTS = ['APPLICATION_RECEIVED', 'INTERVIEW_CONFIRMED', 'JOB_EXPIRING', 'JOB_APPROVAL', 'MESSAGE_RECEIVED'] as const;
export type RecruiterEvent = (typeof RECRUITER_EVENTS)[number];

/** Réglages personnels d'un recruteur (BE-COMP-09, BE-COMP-10). */
export interface RecruiterSettings {
  /** Ajoutée aux messages envoyés aux candidats. */
  signature: string | null;
  /** Plages d'entretien de la semaine : jour 1 (lundi) à 7, heures `HH:mm`. */
  availability: { day: number; start: string; end: string }[];
  mutedInApp: RecruiterEvent[];
  mutedEmail: RecruiterEvent[];
  language: 'fr' | 'en';
  timeZone: string;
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
  'IDENTITY_REVEALED',
  'PERSONAL_DATA_EXPORTED',
  'ACCOUNT_PURGED_INACTIVE',
  'COMPANY_REVIEW_PUBLISHED',
  'COMPANY_REVIEW_HIDDEN',
  'HUMAN_REVIEW_REQUESTED',
  'HUMAN_REVIEW_ANSWERED',
  'OFFER_LETTER_SENT',
  'OFFER_LETTER_NEGOTIATED',
  'OFFER_LETTER_ACCEPTED',
  'OFFER_LETTER_DECLINED',
  'OFFER_LETTER_WITHDRAWN',
  'OFFER_LETTER_SIGNED',
  'HIRING_DOCUMENT_VIEWED',
  'APPLICATIONS_EXPORTED',
  'JOB_REPORTS_DISMISSED',
  'SUPPORT_REQUEST_HANDLED',
  'COMPANY_MEMBER_ROLE_CHANGED',
  'COMPANY_MEMBER_REMOVED',
  'PIPELINE_UPDATED',
  'APPLICATION_STAGE_CHANGED',
  'APPLICATION_MOVED_BY_RULE',
  'AI_INTERVIEW_CONFIGURED',
  'AI_INTERVIEW_INVITED',
  'AI_INTERVIEW_CONSENT_GIVEN',
  'AI_INTERVIEW_REFUSED',
  'AI_INTERVIEW_CONSENT_WITHDRAWN',
  'AI_INTERVIEW_VIEWED',
  'AI_INTERVIEW_RECORDING_PLAYED',
  'AI_INTERVIEW_REVIEWED',
  'FEATURE_ENABLED',
  'FEATURE_DISABLED',
  'ANNOUNCEMENT_PUBLISHED',
  'ANNOUNCEMENT_REMOVED',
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

/** Entonnoir (BE-DASH-03) : candidatures ayant atteint chaque étape ; `conversionRate` (0 à 1) depuis l'étape précédente. */
export interface HiringFunnel {
  steps: { status: ApplicationStatus; reached: number; conversionRate: number | null }[];
  rejected: number;
  averageTimeToHireDays: number | null;
}

export type ReportReason = 'SCAM' | 'DISCRIMINATION' | 'MISLEADING' | 'INAPPROPRIATE' | 'OTHER';

/** Offre signalée par des candidats (BE-ADMIN-04) ; l'auteur du signalement n'est jamais nommé. */
export interface ReportedJob {
  jobId: string;
  title: string;
  companyId: string;
  status: JobStatus;
  count: number;
  reports: { reason: ReportReason; comment: string | null; createdAt: string }[];
}

export interface FaqArticle {
  id: string;
  question: string;
  answer: string;
  updatedAt: string;
}

export type SupportStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';

/** Demande au support (BE-SUP-01). */
export interface SupportRequest {
  id: string;
  authorId: string;
  authorRole: Role;
  subject: string;
  message: string;
  status: SupportStatus;
  reply: string | null;
  createdAt: string;
  repliedAt: string | null;
}

export interface MarketCount {
  name: string;
  offers: number;
}

/** Où le candidat a trouvé l'offre (BE-DASH-06). */
export type ApplicationSource =
  | 'PLATFORM'
  | 'CAREER_SITE'
  | 'WIDGET'
  | 'JOB_FEED'
  | 'JOB_ALERT'
  | 'INVITATION'
  | 'SHARED_LINK'
  | 'REFERRAL';

/** Candidatures déposées de `from` à `to` inclus (BE-DASH-06) ; 12 mois sans période demandée. */
export interface ApplicationTrends {
  from: string;
  to: string;
  unit: 'DAY' | 'WEEK' | 'MONTH';
  received: number;
  /** Sur la période de même durée juste avant. */
  previousReceived: number;
  /** `start` : le jour, le lundi ou le premier du mois ; les périodes vides valent 0. */
  points: { start: string; received: number }[];
  /** Durée moyenne passée à chaque étape par les candidatures qui l'ont quittée ; null si aucune. */
  steps: { status: ApplicationStatus; averageDays: number | null; left: number }[];
  /** `source` null : candidature d'avant l'enregistrement de l'origine. */
  sources: { source: ApplicationSource | null; received: number; interviews: number; hired: number; averageScore: number | null }[];
}

/** Offres publiées des 90 derniers jours (BE-DASH-05), 20 valeurs au plus, la plus fréquente d'abord. */
export interface MarketStats {
  offers: number;
  skills: MarketCount[];
  contracts: MarketCount[];
  cities: MarketCount[];
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  action: string;
  resourceType: string;
  /** null pour un réglage de la plateforme. */
  resourceId: string | null;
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
