// Demo data — fictitious companies and people. Shapes follow DATA_MODEL.md exactly.

import type { AiFeature, AiUsageFigures, Announcement, FeatureKey } from '../control';
import type {
  CVParsingResult,
  CodeAnswer,
  Account,
  Application,
  ApplicationNote,
  HumanReview,
  InterviewEvaluation,
  ApplicationSource,
  ApplicationStatus,
  AuditLogEntry,
  CandidateLanguage,
  CandidateProfile,
  CandidateSkill,
  ChecklistItem,
  Company,
  Invitation,
  Job,
  JobAlert,
  JobCategory,
  JobTemplate,
  LanguageLevel,
  MessageTemplate,
  MyReview,
  OfferTemplate,
  OfferTerms,
  Onboarding,
  TeamOfferLetter,
  ApiKey,
  Pipeline,
  Portfolio,
  RecruitmentEventInput,
  RecruiterProfile,
  RecruiterSettings,
  RecruitmentStage,
  Referral,
  SkillLevel,
  TechnicalTest,
  ThreadMessage,
  FaqArticle,
  ReportReason,
  SupportRequest,
  Webhook,
} from '../../types';
import type { Campaign, CampaignRecipient } from '../campaigns';
import type { MentoringKind } from '../mentoring';
import type { TeamCallNotes } from '../callNotes';
import type { MyReferenceRequest, RefereeInput, ReferenceAnswer } from '../references';
import type { PracticeReport } from '../coaching';
import type { Tracked, TrackedStatus } from '../tracker';
import type { StoredFirstInterview, StoredSetup } from './firstInterviews';
import type { ScreeningReply } from '../applications';
import bannerImage from '../../assets/tunis-avenue-habib-bourguiba.jpg';
import coverImage from '../../assets/demo-cover.jpg';
import { siteLocation } from '../../lib/companyPage';
import { composeDescription } from '../../lib/jobForm';
import { DEFAULT_LETTER, fillLetter, termsDraft } from '../../lib/offers';
import { DEFAULT_VISIBILITY } from '../../lib/profile';
import { EMPTY_PREFERENCES } from '../../lib/preferences';
import { computeMatch } from './scoring';

export const DEMO_PASSWORD = 'demo1234';

export const DEMO_ACCOUNTS = {
  candidate: 'candidat@demo.tn',
  recruiter: 'recruteur@demo.tn',
  admin: 'admin@demo.tn',
} as const;

export interface MockDb {
  version: number;
  accounts: (Account & { password: string })[];
  profiles: CandidateProfile[];
  /** Candidats ayant exercé leur droit à l'oubli : seul l'id subsiste. */
  deletedCandidates: string[];
  companies: Company[];
  jobs: Job[];
  applications: Application[];
  /** BE-APP-11 */
  pendingApplications: { jobId: string; candidateId: string; coverLetter?: string; answers?: ScreeningReply[]; createdAt: string }[];
  audit: AuditLogEntry[];
  /** Nom du fichier CV par candidat (le contenu reste en mémoire pendant la session). */
  cvFiles: Record<string, string>;
  /** Horodatage (ms) du dernier dépôt de CV par candidat : l'analyse « se termine » quelques secondes plus tard. */
  cvUploadedAt: Record<string, number>;
  /** Le jeton reste côté « serveur » : l'API ne le renvoie jamais. */
  invitations: (Invitation & { companyId: string; token: string })[];
  /** Offres favorites des candidats (EXT-SAVED-01). */
  savedJobs: { candidateId: string; jobId: string; savedAt: string }[];
  /** Couvertures des offres (BE-JOB-24) : URL `data:`, ou adresse d'une image de démonstration. */
  covers: Record<string, string>;
  /** Photo of each candidate who has one, as a data URL (BE-USER-09). */
  photos: Record<string, string>;
  /** Notes d'équipe sur les candidatures (EXT-APP-03). */
  notes: ApplicationNote[];
  /** Évaluations d'entretien de l'équipe (BE-INT-03), une par recruteur, candidature et tour. */
  evaluations: InterviewEvaluation[];
  /** Pipelines enregistrés (BE-PIPE-01), par offre ou par entreprise. */
  pipelines: Record<string, Pipeline>;
  /** Avis sur les entreprises (BE-COMP-06), un par candidature ; l'auteur reste côté « serveur ». */
  reviews: (MyReview & { candidateId: string; reportedAt: string | null; reportReason: string | null; moderatedAt: string | null })[];
  /** Revues humaines demandées par les candidats (BE-FAIR-03). */
  humanReviews: (HumanReview & { candidateId: string; answeredBy: string | null })[];
  /** Propositions d'embauche, leurs modèles et les arrivées (BE-OFFER-01 à 04). */
  offerTemplates: (OfferTemplate & { companyId: string })[];
  offerLetters: (TeamOfferLetter & { companyId: string })[];
  onboardingTemplates: Record<string, ChecklistItem[]>;
  onboardings: (Omit<Onboarding, 'canReadDocuments'> & { companyId: string })[];
  /** Documents reçus, en URL `data:`, par élément de la liste d'arrivée. */
  hiringFiles: Record<string, string>;
  /** Premiers entretiens menés par l'IA (BE-AIINT-01 à 05), et leur réglage par offre. */
  firstInterviewSetups: Record<string, StoredSetup>;
  firstInterviews: StoredFirstInterview[];
  /** Profils personnels des recruteurs (BE-COMP-08). */
  recruiterProfiles: RecruiterProfile[];
  /** Alertes emploi (BE-JOB-07), modèles d'offres (BE-JOB-13), tests techniques par offre et passages (BE-JOB-11). */
  alerts: (JobAlert & { candidateId: string })[];
  templates: JobTemplate[];
  tests: Record<string, MockTest>;
  testAttempts: MockAttempt[];
  /** Messages des candidatures (BE-MSG-01) et modèles de l'entreprise (BE-COMP-04). */
  messages: (ThreadMessage & { applicationId: string })[];
  messageTemplates: (MessageTemplate & { companyId: string })[];
  /** Signalements d'offres (BE-ADMIN-04), FAQ et demandes au support (BE-SUP-01). */
  jobReports: { jobId: string; candidateId: string; reason: ReportReason; comment: string | null; createdAt: string; closed: boolean }[];
  faq: FaqArticle[];
  supportRequests: SupportRequest[];
  /** Bilans de simulation gardés par les candidats (AI-INT-04). Absent des bases créées avant. */
  practiceReports?: (PracticeReport & { id: string; candidateId: string })[];
  /** Centre de contrôle (BE-CTRL-01, 02, AI-USAGE-01). Absent des bases créées avant. */
  featureSwitches?: Partial<Record<FeatureKey, { enabled: boolean; updatedAt: string }>>;
  announcements?: Announcement[];
  aiUsage?: (AiUsageFigures & { day: string; feature: AiFeature })[];
  /** Références demandées et données (BE-REF-01). Absentes des bases créées avant. */
  referenceRequests?: (Omit<MyReferenceRequest, 'references'> & { candidateId: string })[];
  references?: StoredReference[];
  /** Notes de l'IA pendant les entretiens (BE-NOTES-01), une par candidature. Absentes des bases créées avant. */
  callNotes?: StoredCallNotes[];
  /** Mentorat (BE-MENT-01) : mentors, créneaux et séances. Absents des bases créées avant. */
  mentors?: StoredMentor[];
  mentoringSessions?: StoredSession[];
  /** Messages aux viviers (BE-CAMP-01). Absent des bases créées avant. */
  campaigns?: StoredCampaign[];
  /** CV importés par les entreprises (AI-IMPORT-01). Absent des bases créées avant. */
  importedCvs?: {
    id: string;
    companyId: string;
    fileName: string;
    size: number;
    fullName: string;
    email: string | null;
    phone: string | null;
    headline: string | null;
    importedAt: string;
    cv: CVParsingResult;
  }[];
  /** Parcours de carrière (AI-CAREER-01), par candidat. Absent des bases créées avant. */
  careerPaths?: Record<string, { title: string; offers: number; updatedAt: string; skills: { name: string; offers: number; done: boolean[] }[] }>;
  /** Candidatures faites sur d'autres sites (BE-TRACK-01), visibles par leur candidat seulement. */
  tracked: (Tracked & { candidateId: string })[];
  /** Événements de recrutement (BE-EVT-01), inscriptions dans l'ordre d'arrivée. */
  events: MockEvent[];
  /** Double authentification (BE-AUTH-09), par compte. */
  twoFactor: Record<string, { enabled: boolean; backupCodes: string[] }>;
  /** Clés d'API (BE-API-01) et webhook par entreprise (BE-API-02). */
  apiKeys: (ApiKey & { companyId: string })[];
  webhooks: Record<string, Webhook>;
  /** Portfolios (BE-USER-07), par candidat. */
  portfolios: Record<string, Portfolio>;
  /** Vivier (BE-COMP-07) et invitations à postuler (BE-REC-02). */
  talentLists: { id: string; companyId: string; name: string; entries: { candidateId: string; tags: string[]; addedAt: string }[] }[];
  jobInvitations: { jobId: string; candidateId: string; invitedAt: string }[];
  /** Cooptations (BE-APP-10). */
  referrals: Referral[];
  /** Réglages personnels des recruteurs (BE-COMP-09), par compte. */
  recruiterSettings: Record<string, RecruiterSettings>;
  /** Liens de vérification d'e-mail « envoyés » (BE-AUTH-08) ; le jeton reste côté « serveur ». */
  emailVerifications: { token: string; accountId: string; expiresAt: string; usedAt: string | null }[];
}

export interface MockEvent extends RecruitmentEventInput {
  id: string;
  companyId: string;
  companyName: string;
  cancelled: boolean;
  registrations: { candidateId: string; registeredAt: string }[];
}

export type MockTest = TechnicalTest;
export interface MockAttempt {
  jobId: string;
  candidateId: string;
  expiresAt: string;
  submittedAt: string | null;
  score: number | null;
  code?: CodeAnswer[];
}

export const DB_VERSION = 34;

export type StoredCallNotes = Omit<TeamCallNotes, 'current' | 'draftPending' | 'outdated'>;

export interface StoredReference extends RefereeInput {
  id: string;
  applicationId: string;
  sentAt: string;
  answeredAt: string | null;
  refused: boolean;
  answer: ReferenceAnswer | null;
}

export interface StoredMentor {
  userId: string;
  headline: string;
  bio: string;
  topics: string[];
  active: boolean;
}

/** `candidateId` null : créneau libre. */
export interface StoredSession {
  id: string;
  mentorId: string;
  startsAt: string;
  durationMinutes: number;
  candidateId: string | null;
  kind: MentoringKind | null;
  goal: string | null;
  cancelled: boolean;
  feedback: string | null;
  rating: number | null;
  ratingComment: string | null;
}

export interface StoredCampaign extends Omit<Campaign, 'recipients' | 'read' | 'interested' | 'declined'> {
  companyId: string;
  recipients: (Omit<CampaignRecipient, 'candidate'> & { candidateId: string })[];
}

/** `YYYY-MM-DD` relatif à aujourd'hui (UTC) : les dates limites de la démo restent dans le futur. */
const dayFromNow = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
/** Instant à `days` jours d'ici, à l'heure ronde `hour` (UTC). */
/** Trente jours d'appels à l'IA, moins nombreux le week-end. */
function aiUsage() {
  const weights: [AiFeature, number, number][] = [['MATCHING', 34, 0.0011], ['CV', 9, 0.0042], ['COPILOT', 6, 0.0065], ['PRACTICE', 5, 0.0038], ['OFFER_WRITING', 3, 0.0021], ['TRACKER', 2, 0.0034]];
  return Array.from({ length: 30 }, (_, ago) => {
    const day = dayFromNow(-ago);
    const share = [0, 6].includes(new Date(day).getUTCDay()) ? 0.3 : 0.8 + ((ago * 7) % 5) / 10;
    return weights.map(([feature, perDay, price]) => {
      const calls = Math.round(perDay * share);
      return { day, feature, calls, failures: feature === 'CV' && ago % 9 === 4 ? 1 : 0, prompt_tokens: calls * 1800, completion_tokens: calls * 320, cost: calls * price };
    });
  }).flat();
}

const atFromNow = (days: number, hour: number) => {
  const d = new Date(Date.now() + days * 86400000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};

/** Slots and sessions of the two demo mentors (BE-MENT-01). */
function mentoringSessions(sami: string, rim: string, candidateId: string): StoredSession[] {
  const session = (n: number, mentorId: string, startsAt: string, more: Partial<StoredSession> = {}): StoredSession => ({
    id: `5e0b7c31-9d42-4f6a-8b17-0c5f4d2e${String(n).padStart(4, '0')}`, mentorId, startsAt, durationMinutes: 30, candidateId: null, kind: null,
    goal: null, cancelled: false, feedback: null, rating: null, ratingComment: null, ...more,
  });
  return [
    session(1, rim, atFromNow(-6, 16), {
      candidateId, kind: 'MOCK_INTERVIEW', goal: 'M’entraîner à présenter mes projets avant un entretien technique.',
      feedback: 'Vos projets sont solides. Commencez par le résultat obtenu, puis expliquez vos choix. Préparez aussi une question sur l’équipe.',
      rating: 5, ratingComment: 'Des conseils concrets, merci !',
    }),
    session(2, sami, atFromNow(2, 9), { candidateId, kind: 'ADVICE', goal: 'Savoir si mon CV est assez clair pour un poste backend.' }),
    session(3, sami, atFromNow(2, 10)),
    session(4, sami, atFromNow(4, 13)),
    session(5, rim, atFromNow(1, 16)),
    session(6, rim, atFromNow(3, 15)),
    session(7, rim, atFromNow(3, 16)),
  ];
}

/** What the demo candidate follows on other sites (BE-TRACK-01). */
function trackedOffers(candidateId: string): MockDb['tracked'] {
  const id = (n: number) => `7c2f9d10-41b6-4e0d-9a3e-0c5f4d2e${String(n).padStart(4, '0')}`;
  const offer = (n: number, daysAgo: number, statuses: TrackedStatus[], more: Partial<Tracked> & { title: string }) => ({
    candidateId, id: id(n), company: null, location: 'Tunis', contractType: 'CDI' as const, workMode: null, salary: null, source: null, url: null,
    description: null, skills: [], deadline: null, appliedOn: statuses.length > 1 ? dayFromNow(1 - daysAgo) : null, status: statuses.at(-1)!,
    statusHistory: statuses.map((status, i) => ({ status, changedAt: atFromNow(i * 2 - daysAgo, 9) })), notes: [], events: [], coverLetter: null,
    adaptedCv: null, receivedOffer: null, contacts: [], documents: [],
    createdAt: atFromNow(-daysAgo, 9), updatedAt: atFromNow(-daysAgo, 9), ...more,
  });
  return [
    offer(1, 12, ['TO_APPLY', 'APPLIED', 'INTERVIEW'], {
      title: 'Développeur Java Spring', company: 'Méditerranée Paiements', source: 'LinkedIn', workMode: 'HYBRID', salary: '3 200 DT net par mois',
      url: 'https://www.linkedin.com/jobs/', skills: ['Java', 'Spring Boot', 'Kafka', 'PostgreSQL'],
      description: 'Au sein de l’équipe Encaissement, vous développez des services Java et Spring Boot, échangez des événements avec Kafka et suivez leur mise en production.\n\nVotre profil : 3 ans d’expérience, une bonne maîtrise de PostgreSQL et le goût du travail en équipe.',
      notes: [{ id: id(16), text: 'Sonia (RH) rappelle après l’entretien.\nDemander la taille de l’équipe et le rythme des astreintes.', createdAt: atFromNow(-5, 14), updatedAt: atFromNow(-5, 14) }],
      contacts: [{ id: id(19), name: 'Sonia Ben Ali', role: 'Chargée de recrutement', email: 'sonia.benali@example.com', phone: '+216 71 000 000' }],
      events: [
        { id: id(17), type: 'INTERVIEW', title: 'Entretien technique', startsAt: atFromNow(3, 9), durationMinutes: 60, location: 'https://meet.example.com/paiements', remindBefore: 1440 },
        { id: id(18), type: 'FOLLOW_UP', title: 'Relancer Sonia', startsAt: atFromNow(8, 8), durationMinutes: 15, location: null, remindBefore: 0 },
      ],
    }),
    offer(2, 6, ['TO_APPLY', 'APPLIED'], { title: 'Ingénieur backend', company: 'Atlas Santé', source: 'Keejob', location: 'Sousse', skills: ['Java', 'Docker'] }),
    offer(3, 2, ['TO_APPLY'], { title: 'Développeur full stack', company: 'Cap Bon Énergie', source: 'Indeed', workMode: 'REMOTE', deadline: dayFromNow(5), skills: ['React', 'TypeScript'] }),
    offer(4, 30, ['TO_APPLY', 'APPLIED', 'REJECTED'], { title: 'Développeur mobile', company: 'Sahel Mobilité', source: 'TanitJobs', location: 'Sfax' }),
    offer(5, 25, ['TO_APPLY', 'APPLIED', 'INTERVIEW', 'OFFER'], {
      title: 'Développeur backend Java', company: 'Carthage Assurances', source: 'LinkedIn', workMode: 'HYBRID', skills: ['Java', 'Spring Boot', 'PostgreSQL'],
      receivedOffer: { monthlySalary: 2900, yearlyBonus: null, remoteDays: 1, commuteMinutes: 50, leaveDays: 24, startOn: dayFromNow(40), answerBy: dayFromNow(6), benefits: 'Mutuelle, tickets restaurant' },
    }),
    offer(6, 28, ['TO_APPLY', 'APPLIED', 'INTERVIEW', 'OFFER'], {
      title: 'Ingénieur logiciel', company: 'Hannibal Télécom', source: 'Keejob', contractType: 'CDD', location: 'Ariana', skills: ['Java', 'Angular'],
      receivedOffer: { monthlySalary: 3100, yearlyBonus: 1500, remoteDays: 3, commuteMinutes: 25, leaveDays: 20, startOn: null, answerBy: dayFromNow(9), benefits: null },
    }),
  ];
}

const JOB_IDS = [
  '43b7a3a6-9a8d-4a03-980d-7b71d8f56413',
  '759cde66-bacf-43d0-8b1f-9163ce9ff57f',
  'ec1b8ca1-f91e-4d4c-9ff4-9b7889463e85',
  '4b0dbb41-8d52-48f1-942c-3fe860e7a113',
  'e2acf72f-9e57-4f7a-a0ee-89aed453dd32',
  '3139d32c-93cd-49bf-9c94-1cf0dc98d2c1',
  'a9488d99-0bbb-4599-91ce-5dd2b45ed1f0',
  'fc377a4c-4a15-444d-85e7-ce8a3a578a8e',
  'ddd1dfb2-3b98-4ef8-9af6-1a26146d3f31'
];
const APPLICATION_IDS = [
  '7412b293-4729-4739-a14f-f3d719db3ad0',
  '29a3b2e9-5d65-4441-9588-42dea2bc372f',
  'ab9099a4-35a2-40ae-9af3-05535ec42e08',
  'aefcfad8-efc8-4849-b3aa-7efe4458a885',
  'a28defe3-9bf0-4273-9247-6f57a5e5a5ab',
  '3eabedcb-baa8-4dd4-88bd-64072bcfbe01',
  '451b4cf3-6123-4df7-b656-af7229d4beef',
  'b02b61c4-a3d7-4628-ace6-6fa2fd5166e6',
  '5304317f-af42-412f-b838-b3268e944239',
  '0e51f30d-c6a7-4e39-84b0-32ccd7c524a5',
  'ce177b4e-0837-48a3-9261-a7ab3aa2e4f9'
];
const AUDIT_IDS = [
  '10f1bc81-448a-4a9e-a6b2-bc5b50c187fc',
  '9132b63e-f162-47e4-a9c3-49e03602f8ac',
  '366eb16f-508e-4ad7-b7c9-3acfe059a0ee',
  'e27a984d-6548-41d0-bfcd-9eb1a7cad415',
  '24933b83-7577-40a9-a491-f0b2ea1fca65',
  'beb79919-3f22-4af8-a3be-d01d43cf2fde',
  'bf3c4c06-4343-48bc-89fa-6a688fb5d27b',
  '956269f0-e5d7-4875-adad-d6c795a76d79',
  'ff50bde4-3825-47b8-9cab-cc97663f1c97',
  '7e570ddf-8270-40a8-a369-b584ff5e9ff0',
  'dc713d96-0c0f-4195-817a-f08a1745d6d8',
  '28f49481-a0a0-4dc4-a720-9bdf1c11f735'
];


const T = (iso: string) => `${iso}T09:00:00Z`;

function account(id: string, email: string, role: Account['role'], createdAt: string): Account & { password: string } {
  return {
    id,
    email,
    role,
    status: 'ACTIVE',
    emailVerified: true,
    createdAt: T(createdAt),
    updatedAt: T(createdAt),
    password: DEMO_PASSWORD,
  };
}

/** `'Java:EXPERT:6'` → compétence avec niveau et années ; `'Docker'` → niveau « à confirmer » (BE-USER-10). */
function sk(spec: string): CandidateSkill {
  const [name, level, years] = spec.split(':');
  return { name, level: (level as SkillLevel) || null, years: years ? Number(years) : null };
}

/** `'Anglais:B2'` → langue avec son niveau CECRL ; `'Allemand'` → sans niveau (BE-USER-11). */
function lg(spec: string): CandidateLanguage {
  const [language, level] = spec.split(':');
  return { language, level: (level as LanguageLevel) || null };
}

function profile(
  p: Omit<CandidateProfile, 'deleted' | 'cvUrl' | 'cvParsedAt' | 'cvAnalysisStatus' | 'createdAt' | 'updatedAt' | 'skills' | 'languages'> & {
    skills: string[];
    languages: string[];
    since: string;
    cv?: boolean;
  },
): CandidateProfile {
  const { since, cv = true, skills, languages, ...rest } = p;
  return {
    preferences: structuredClone(EMPTY_PREFERENCES),
    headline: null,
    about: null,
    photoUrl: null,
    certifications: [],
    softSkills: [],
    interests: [],
    visibility: structuredClone(DEFAULT_VISIBILITY),
    ...rest,
    skills: skills.map(sk),
    languages: languages.map(lg),
    cvUrl: cv ? `/api/v1/users/candidates/${p.id}/cv` : null,
    cvParsedAt: cv ? T(since) : null,
    cvAnalysisStatus: cv ? 'DONE' : 'NONE',
    createdAt: T(since),
    updatedAt: T(since),
    deleted: false,
  };
}

const FIRST_INTERVIEW: StoredSetup = {
  enabled: true,
  autoInvite: false,
  questions: [
    { criterion: 'Motivation', text: 'Qu’est-ce qui vous attire dans ce poste, et pourquoi maintenant ?' },
    { criterion: 'Expérience', text: 'Racontez un projet proche de ce poste : qu’avez-vous fait vous-même, et avec quel résultat ?' },
    { criterion: 'Travail en équipe', text: 'Racontez un désaccord dans une équipe : comment avez-vous avancé ensemble ?' },
  ],
  followUps: 1,
  daysToAnswer: 7,
  retentionDays: 180,
};

/** BE-AIINT-02: an invitation not answered yet. */
function firstInterview(application: Application, job: Job): StoredFirstInterview {
  const { questions, followUps, daysToAnswer, retentionDays } = FIRST_INTERVIEW;
  return {
    applicationId: application.id, jobId: job.id, companyId: job.companyId, candidateId: application.candidateId, jobTitle: job.title,
    status: 'INVITED', mode: null, questions, followUps, daysToAnswer, retentionDays,
    expiresAt: `${dayFromNow(6)}T17:00:00.000Z`, deleteAfter: `${dayFromNow(186)}T17:00:00.000Z`,
    withoutAiOnly: false, consentAt: null, completedAt: null, pendingFollowUp: null, exchanges: [], notes: null, review: null,
  };
}

/** BE-AIINT-05: an interview the company has not read yet. */
function answeredInterview(application: Application, job: Job): StoredFirstInterview {
  const invitation = firstInterview(application, job);
  const at = `${dayFromNow(-1)}T18:20:00.000Z`;
  const [motivation, experience, team] = invitation.questions;
  const given = { followUp: false, answeredAt: at };
  const result = 'Le temps de préparation des livraisons est passé de 40 à 25 minutes, et l’entrepôt utilise encore l’outil.';
  const action = 'J’ai écrit l’API en Spring Boot et les tests, puis j’ai déployé avec Docker.';
  return {
    ...invitation,
    status: 'COMPLETED', mode: 'AI', consentAt: at, completedAt: at, deleteAfter: `${dayFromNow(179)}T18:20:00.000Z`,
    exchanges: [
      { ...given, question: 0, text: motivation.text, answer: 'Le suivi de conteneurs en temps réel m’attire : c’est le type de produit que j’ai envie de construire.' },
      { ...given, question: 1, text: experience.text, answer: `Pour mon projet de fin d’études chez un transporteur, j’étais seul développeur. ${action}` },
      { ...given, followUp: true, question: 1, text: 'Et quel a été le résultat ? Donnez-moi un chiffre si vous en avez un.', answer: result },
      { ...given, question: 2, text: team.text, answer: '' },
    ],
    notes: {
      engine: 'rules',
      preparedAt: at,
      criteria: [
        { criterion: motivation.criterion, level: 'PARTIAL', evidence: [], missing: ['DETAIL'] },
        { criterion: experience.criterion, level: 'SOLID', evidence: [{ quote: result, shows: 'RESULT' }, { quote: action, shows: 'ACTION' }], missing: [] },
        { criterion: team.criterion, level: 'NONE', evidence: [], missing: [] },
      ],
    },
  };
}

/** BE-OFFER-02: Yassine, accepted on the first offer, asks for a higher salary. */
function demoOffer(application: Application, company: Company, recruiterId: string): MockDb['offerLetters'][number] {
  const terms: OfferTerms = {
    jobTitle: 'Développeur·se backend Java',
    contractType: 'CDI',
    salary: 3600,
    startDate: dayFromNow(30),
    endDate: null,
    trialMonths: 6,
    location: 'Tunis',
    benefits: null,
    answerBy: dayFromNow(9),
  };
  const sentAt = `${dayFromNow(-2)}T09:00:00.000Z`;
  const askedAt = `${dayFromNow(-1)}T10:30:00.000Z`;
  const candidateName = 'Yassine Mabrouk';
  const step = { revision: 1, message: null, salary: null, startDate: null };
  return {
    id: '2e5b7c10-4d1f-4a3b-9c21-0c5f4d2e0101',
    applicationId: application.id,
    jobId: application.jobId,
    companyId: company.id,
    candidateId: application.candidateId,
    status: 'NEGOTIATING',
    expired: false,
    revision: 1,
    terms,
    content: DEFAULT_LETTER,
    sent: {
      revision: 1,
      terms,
      text: fillLetter(DEFAULT_LETTER, termsDraft(terms), { candidate: candidateName, company: company.name }).text,
      at: sentAt,
      by: recruiterId,
      signatory: company.name,
      companyName: company.name,
      candidateName,
    },
    history: [
      { ...step, type: 'SENT', at: sentAt, actorId: recruiterId },
      {
        ...step,
        type: 'NEGOTIATED',
        at: askedAt,
        actorId: application.candidateId,
        message: 'Merci beaucoup pour cette proposition ! Vu mes cinq ans d’expérience, seriez-vous prêts à revoir le salaire ?',
        salary: 4000,
      },
    ],
    createdBy: recruiterId,
    createdAt: sentAt,
    updatedAt: askedAt,
    signedAt: null,
    signerName: null,
    documentHash: null,
  };
}

export function createSeed(): MockDb {
  const accounts = [
    account('bdd640fb-0667-4ad1-9c80-317fa3b1799d', DEMO_ACCOUNTS.candidate, 'CANDIDATE', '2026-09-02'),
    account('6b65a6a4-8b81-48f6-b38a-088ca65ed389', DEMO_ACCOUNTS.recruiter, 'RECRUITER', '2026-08-20'),
    account('c241330b-01a9-471f-9e8a-774bcf36d58b', DEMO_ACCOUNTS.admin, 'ADMIN', '2026-08-01'),
    account('23b8c1e9-3924-46de-beb1-3b9046685257', 'skander.jaziri@demo.tn', 'CANDIDATE', '2026-09-10'),
    account('bd9c66b3-ad3c-4d6d-9a3d-1fa7bc8960a9', 'nour.benamor@demo.tn', 'CANDIDATE', '2026-09-12'),
    account('972a8469-1641-4f82-8b9d-2434e465e150', 'malek.gharbi@demo.tn', 'CANDIDATE', '2026-09-14'),
    account('17fc695a-07a0-4a6e-8822-e8f36c031199', 'ines.chaabane@demo.tn', 'CANDIDATE', '2026-09-18'),
    account('9a1de644-815e-46d1-bb8f-aa1837f8a88b', 'yassine.mabrouk@demo.tn', 'CANDIDATE', '2026-09-03'),
    account('47378190-96da-4dac-b2ff-5d2a386ecbe0', 'rh@kerkennah-data.demo.tn', 'RECRUITER', '2026-08-22'),
  ];
  const deletedId = 'b74d0fb1-32e7-4629-8fad-c1a606cb0fb3';
  accounts.push({ ...account(deletedId, `deleted+${deletedId}@invalid`, 'CANDIDATE', '2026-09-05'), status: 'DELETED' });

  const amira = accounts[0];
  const recruiter = accounts[1];
  const kerkennahRecruiter = accounts[8];

  const profiles: CandidateProfile[] = [
    profile({
      id: amira.id,
      firstName: 'Amira',
      lastName: 'Trabelsi',
      email: 'amira.trabelsi@demo.tn',
      phone: '+216 22 418 730',
      location: 'Tunis',
      headline: 'Développeuse backend Java / Spring Boot',
      about: 'Quatre ans à construire des API de facturation.\nJ’aime les bases de données bien modélisées et les tests qui servent vraiment.',
      certifications: [
        { name: 'Oracle Certified Professional Java SE 17', issuer: 'Oracle', issuedAt: '2024-05-14', expiresAt: null, credentialUrl: 'https://catalog-education.oracle.com/', expired: false },
      ],
      softSkills: ['Rigueur', 'Esprit d’équipe', 'Pédagogie'],
      interests: ['Échecs', 'Course à pied'],
      skills: ['Java:ADVANCED:4', 'Spring Boot:ADVANCED:4', 'PostgreSQL:INTERMEDIATE:3', 'Docker:INTERMEDIATE:2', 'REST:ADVANCED:4', 'Git:ADVANCED:5', 'JUnit:INTERMEDIATE:3', 'Maven:INTERMEDIATE:3', 'Python:BEGINNER:1', 'SQL'],
      experiences: [
        { title: 'Développeuse backend', company: 'Medina Soft', startDate: '2022-01', endDate: null, description: 'API Spring Boot pour la facturation de 40 agences, migration vers PostgreSQL 15.' },
        { title: 'Stagiaire Java', company: 'Byrsa Lab', startDate: '2021-02', endDate: '2021-08', description: 'Outil interne de suivi des tickets, tests JUnit.' },
      ],
      education: [{ degree: 'Diplôme d’ingénieur en informatique', institution: 'ESPRIT', year: 2021 }],
      languages: ['Arabe:NATIVE', 'Français:C1', 'Anglais:B2'],
      preferences: {
        targetTitles: ['Développeuse backend', 'Ingénieure Java'],
        contractTypes: ['CDI'],
        expectedSalary: 3200,
        remote: ['HYBRID', 'REMOTE'],
        locations: ['Tunis', 'Ariana'],
        willingToRelocate: false,
        availability: 'ACTIVE',
        availableFrom: null,
        noticePeriodWeeks: 4,
      },
      since: '2026-09-02',
    }),
    profile({
      id: accounts[3].id,
      visibility: { ...DEFAULT_VISIBILITY, searchable: true },
      firstName: 'Skander',
      lastName: 'Jaziri',
      email: 'skander.jaziri@demo.tn',
      phone: '+216 98 102 554',
      location: 'Tunis',
      headline: 'Ingénieur backend, systèmes temps réel',
      about: 'Sept ans de Java, dont quatre sur des flux Kafka à fort volume.',
      certifications: [
        { name: 'Certified Kubernetes Administrator', issuer: 'CNCF', issuedAt: '2022-03-08', expiresAt: '2025-03-08', credentialUrl: 'https://training.linuxfoundation.org/certification/verify/', expired: true },
        { name: 'Confluent Certified Developer for Apache Kafka', issuer: 'Confluent', issuedAt: '2025-09-20', expiresAt: '2027-09-20', credentialUrl: null, expired: false },
      ],
      softSkills: ['Leadership', 'Résolution de problèmes'],
      skills: ['Java:EXPERT:7', 'Spring Boot:EXPERT:6', 'PostgreSQL:ADVANCED:5', 'Docker:ADVANCED:4', 'REST:EXPERT:7', 'Git:ADVANCED:7', 'JUnit:ADVANCED:5', 'Maven:ADVANCED:5', 'Kubernetes:INTERMEDIATE:2', 'Kafka:ADVANCED:3'],
      experiences: [
        { title: 'Ingénieur backend', company: 'Cap Bon Logistics', startDate: '2020-03', endDate: null, description: 'Suivi des conteneurs en temps réel, 2 millions d’événements par jour.' },
        { title: 'Développeur Java', company: 'Sfax Telecom', startDate: '2019-01', endDate: '2020-02', description: '' },
      ],
      education: [{ degree: 'Master Génie Logiciel', institution: 'INSAT', year: 2018 }],
      languages: ['Arabe:NATIVE', 'Français:C2', 'Anglais:C1', 'Allemand:A2'],
      preferences: {
        targetTitles: ['Ingénieur backend', 'Tech lead'],
        contractTypes: ['CDI', 'FREELANCE'],
        expectedSalary: 4500,
        remote: ['REMOTE'],
        locations: ['Tunis'],
        willingToRelocate: true,
        availability: 'ACTIVE',
        availableFrom: '2027-01-04',
        noticePeriodWeeks: 8,
      },
      since: '2026-09-10',
    }),
    profile({
      id: accounts[4].id,
      visibility: { ...DEFAULT_VISIBILITY, searchable: true },
      firstName: 'Nour',
      lastName: 'Ben Amor',
      email: 'nour.benamor@demo.tn',
      phone: null,
      location: 'Ariana',
      headline: 'Développeuse full-stack React / Spring Boot',
      skills: ['Java:ADVANCED:5', 'Spring Boot:ADVANCED:4', 'PostgreSQL:INTERMEDIATE:3', 'Docker:INTERMEDIATE:3', 'REST:ADVANCED:5', 'Git:ADVANCED:5', 'JUnit:INTERMEDIATE:3', 'Maven', 'Kubernetes:BEGINNER:1', 'React:ADVANCED:4'],
      experiences: [
        { title: 'Développeuse full-stack', company: 'Hannibal Systems', startDate: '2021-09', endDate: null, description: 'Portail client React + Spring Boot.' },
      ],
      education: [{ degree: 'Master Génie Logiciel', institution: 'ESPRIT', year: 2021 }],
      languages: ['Arabe:NATIVE', 'Français:B2'],
      preferences: {
        ...EMPTY_PREFERENCES,
        targetTitles: ['Développeuse full-stack'],
        contractTypes: ['CDI'],
        remote: ['HYBRID'],
        availability: 'OPEN',
        noticePeriodWeeks: 12,
      },
      since: '2026-09-12',
    }),
    profile({
      id: accounts[5].id,
      visibility: { ...DEFAULT_VISIBILITY, searchable: true },
      firstName: 'Malek',
      lastName: 'Gharbi',
      email: 'malek.gharbi@demo.tn',
      phone: '+216 55 870 213',
      location: 'Sousse',
      skills: ['Java:INTERMEDIATE:2', 'Spring Boot:BEGINNER:1', 'MySQL:INTERMEDIATE:2', 'Docker', 'REST:INTERMEDIATE:2', 'Git:INTERMEDIATE:2', 'JUnit'],
      experiences: [
        { title: 'Développeur Java junior', company: 'Sahel Info', startDate: '2024-06', endDate: null, description: 'Maintenance d’une application de gestion des stocks.' },
      ],
      education: [{ degree: 'Licence en informatique de gestion', institution: 'ISG Sousse', year: 2023 }],
      languages: ['Arabe:NATIVE', 'Français:B2', 'Anglais:B1'],
      since: '2026-09-14',
    }),
    profile({
      id: accounts[6].id,
      firstName: 'Ines',
      lastName: 'Chaabane',
      email: 'ines.chaabane@demo.tn',
      phone: null,
      location: 'Tunis',
      skills: ['React:EXPERT:4', 'TypeScript:ADVANCED:3', 'CSS:EXPERT:4', 'Git:ADVANCED:4', 'REST:INTERMEDIATE:3', 'Java:BEGINNER:1', 'Docker'],
      experiences: [
        { title: 'Développeuse front-end', company: 'Atlas Mobile', startDate: '2023-02', endDate: null, description: 'Interfaces React pour une application bancaire.' },
      ],
      education: [{ degree: 'Diplôme d’ingénieur en informatique', institution: 'ENSI', year: 2022 }],
      languages: ['Arabe:NATIVE', 'Français:C1'],
      since: '2026-09-18',
    }),
    profile({
      id: accounts[7].id,
      firstName: 'Yassine',
      lastName: 'Mabrouk',
      email: 'yassine.mabrouk@demo.tn',
      phone: '+216 20 334 981',
      location: 'Tunis',
      skills: ['Java:ADVANCED:5', 'Spring Boot:ADVANCED:5', 'PostgreSQL:ADVANCED:5', 'Docker:INTERMEDIATE:3', 'REST:ADVANCED:5', 'Git', 'JUnit', 'Maven', 'GraphQL:BEGINNER:1'],
      experiences: [
        { title: 'Développeur backend', company: 'Zitouna Pay', startDate: '2021-04', endDate: null, description: 'Paiement mobile, Spring Boot + PostgreSQL en production.' },
      ],
      education: [{ degree: 'Licence fondamentale en informatique', institution: 'FST', year: 2020 }],
      languages: ['Arabe:NATIVE', 'Français', 'Anglais:B2'],
      since: '2026-09-03',
    }),
  ];

  const companies: Company[] = [
    {
      id: '6c307511-b2b9-437a-a8df-6ec4ce4a2bbd',
      name: 'Carthage Fret',
      slug: 'carthage-fret',
      plan: 'PREMIUM',
      planSince: '2026-09-01T09:00:00Z',
      sector: 'Transport et logistique',
      description: 'Transitaire basé aux Berges du Lac. Nous suivons 1 200 conteneurs par mois entre Radès, Marseille et Hambourg, et nous construisons nos propres outils de suivi.',
      logoUrl: null,
      benefits: ['Mutuelle', 'Tickets restaurant', 'Télétravail', 'Formation'],
      // The API only takes http(s) URLs: the bundled picture is served by the app itself.
      bannerUrl: new URL(bannerImage, location.origin).href,
      tagline: 'Le fret, suivi de bout en bout.',
      brandColor: '#f2a900',
      size: '51-200',
      foundedYear: 2009,
      website: 'https://carthage-fret.demo.tn',
      socialLinks: { linkedin: 'https://www.linkedin.com/company/carthage-fret-demo', github: 'https://github.com/carthage-fret-demo' },
      sites: [
        { id: '9b1f4c1e-6a51-4a0e-9d53-0a1c5e7b0001', name: 'Siège', address: 'Rue du Lac Léman, Les Berges du Lac', city: 'Tunis' },
        { id: '9b1f4c1e-6a51-4a0e-9d53-0a1c5e7b0002', name: 'Terminal', address: 'Zone portuaire, quai 7', city: 'Radès' },
      ],
      photos: [
        { id: '9b1f4c1e-6a51-4a0e-9d53-0a1c5e7b0011', url: new URL(bannerImage, location.origin).href },
        { id: '9b1f4c1e-6a51-4a0e-9d53-0a1c5e7b0012', url: new URL(coverImage, location.origin).href },
      ],
      values: ['Dire les délais tels qu’ils sont', 'Apprendre chaque semaine', 'Respecter le temps des équipes de quai'],
      testimonials: [
        {
          name: 'Leïla Mansour',
          jobTitle: 'Développeuse backend',
          text: 'Je suis arrivée junior. Au bout de six mois je déployais seule, avec quelqu’un pour relire chaque changement.',
        },
        { name: 'Karim Ben Salah', jobTitle: 'Chef de quai', text: 'L’outil de suivi est fait avec nous : on teste sur le quai avant tout le monde.' },
      ],
      technologies: ['Java', 'Spring Boot', 'PostgreSQL', 'Kafka', 'Docker', 'Kubernetes', 'React', 'TypeScript'],
      members: [recruiter.id],
    },
    {
      id: '371ecd7b-27cd-4130-8722-9389571aa876',
      name: 'Kerkennah Data',
      slug: 'kerkennah-data',
      sector: 'Données et IA',
      description: 'Cabinet de data engineering à Sfax, au service des industriels du Sahel.',
      logoUrl: null,
      benefits: ['Télétravail', 'Horaires flexibles', 'Prime annuelle'],
      size: '11-50',
      foundedYear: 2018,
      brandColor: '#0b6e4f',
      technologies: ['Python', 'Spark', 'Airflow', 'PostgreSQL'],
      bannerUrl: null,
      members: [kerkennahRecruiter.id],
    },
    {
      id: '1a2a73ed-562b-4f79-8374-59eef50bea63',
      name: 'Sahel Énergie',
      slug: 'sahel-energie',
      sector: 'Énergie',
      description: 'Exploitation de centrales solaires dans le Sahel tunisien.',
      logoUrl: null,
      members: [],
    },
    {
      id: '5be6128e-18c2-4797-a142-ea7d17be3111',
      name: 'Atlas Mobile',
      slug: 'atlas-mobile',
      sector: 'Applications mobiles',
      description: 'Studio d’applications mobiles pour la banque et l’assurance.',
      logoUrl: null,
      members: [],
    },
  ];
  const [fret, kerkennah, sahel, atlas] = companies;

  const job = (
    n: number,
    company: Company,
    title: string,
    experienceLevel: Job['experienceLevel'],
    contractType: Job['contractType'],
    location: string,
    status: Job['status'],
    publishedAt: string | null,
    requiredSkills: string[],
    description: string,
  ): Job => ({
    id: JOB_IDS[n - 1],
    companyId: company.id,
    title,
    description,
    missions: description,
    profile: null,
    offer: null,
    // BE-JOB-18: the last two skills of a long list are only desired, the others mandatory.
    requiredSkills: requiredSkills.map((name, i) => ({
      name,
      mandatory: requiredSkills.length < 4 || i < requiredSkills.length - 2,
      weight: i === 0 ? 5 : requiredSkills.length >= 4 && i >= requiredSkills.length - 2 ? 2 : 3,
      minLevel: i === 0 ? 4 : null,
    })),
    experienceLevel,
    contractType,
    location,
    status,
    publishedAt: publishedAt ? T(publishedAt) : null,
    updatedAt: T(publishedAt ?? '2026-09-25'),
    moderationReason: null,
    workMode: 'ON_SITE',
    salaryMin: null,
    salaryMax: null,
    applicationDeadline: null,
    positions: 1,
  });

  const jobs: Job[] = [
    job(1, fret, 'Développeur·se backend Java', 'SENIOR', 'CDI', 'Tunis, Les Berges du Lac', 'PUBLISHED', '2026-10-01',
      ['Java', 'Spring Boot', 'PostgreSQL', 'Docker', 'REST', 'Git', 'JUnit', 'Maven', 'Kubernetes', 'GraphQL'],
      'Vous rejoignez l’équipe de quatre personnes qui construit notre outil de suivi des conteneurs. Vous reprenez l’API de réservation (Spring Boot, PostgreSQL), la découpez en services et la déployez sur Kubernetes. Échanges réguliers avec notre bureau de Hambourg.'),
    job(2, fret, 'Développeur·se front-end React', 'INTERMEDIATE', 'CDI', 'Tunis, Les Berges du Lac', 'PUBLISHED', '2026-10-06',
      ['React', 'TypeScript', 'CSS', 'Git', 'REST', 'Vite'],
      'Vous construisez l’écran de suivi que nos clients consultent chaque jour : carte des conteneurs, alertes de retard, documents douaniers.'),
    job(3, fret, 'Stage data analyst', 'JUNIOR', 'STAGE', 'Tunis, Les Berges du Lac', 'DRAFT', null,
      ['Python', 'SQL', 'Power BI', 'Excel'],
      'Stage de six mois pour mesurer les délais de dédouanement et les présenter à la direction.'),
    job(4, fret, 'Responsable exploitation', 'LEAD', 'CDI', 'Radès', 'MODERATED', '2026-08-25',
      ['Gestion d’équipe', 'Logistique', 'Excel', 'SAP'],
      'Encadrement de l’équipe de quai de Radès (12 personnes).'),
    job(5, kerkennah, 'Data engineer', 'SENIOR', 'CDI', 'Sfax', 'PUBLISHED', '2026-09-28',
      ['Python', 'SQL', 'Spark', 'Airflow', 'Docker', 'Kafka', 'PostgreSQL'],
      'Pipelines de données pour trois industriels de l’huile d’olive : collecte, nettoyage, tableaux de bord de production.'),
    job(6, sahel, 'Ingénieur·e DevOps', 'INTERMEDIATE', 'CDD', 'Sousse', 'PUBLISHED', '2026-10-03',
      ['Docker', 'Kubernetes', 'Terraform', 'Linux', 'Git', 'CI/CD'],
      'Mise en place de l’infrastructure de supervision de nos 14 centrales solaires. CDD de 12 mois.'),
    job(7, atlas, 'Développeur·se Android', 'JUNIOR', 'FREELANCE', 'Tunis', 'PUBLISHED', '2026-09-20',
      ['Kotlin', 'Android', 'Jetpack Compose', 'Git', 'REST'],
      'Mission de quatre mois sur l’application mobile d’un assureur.'),
    job(8, kerkennah, 'Alternance ingénieur·e machine learning', 'JUNIOR', 'ALTERNANCE', 'Sfax', 'PUBLISHED', '2026-10-09',
      ['Python', 'PyTorch', 'SQL', 'Docker', 'Git'],
      'Alternance de deux ans : modèles de prévision de rendement pour les huileries.'),
    job(9, sahel, 'Chef·fe de projet SI', 'LEAD', 'CDI', 'Sousse', 'PUBLISHED', '2026-09-30',
      ['Gestion de projet', 'Agile', 'Scrum', 'SQL', 'Java'],
      'Pilotage du remplacement de notre ERP, en lien avec trois prestataires.'),
  ];
  // BE-COMP-13: the first offer takes its location from the head office.
  jobs[0].siteId = fret.sites![0].id;
  jobs[0].location = siteLocation(fret.sites![0]);
  jobs[3].moderationReason = 'Annonce en doublon d’une offre déjà publiée.';
  // BE-JOB-17: the first offer is written in three sections; the others only have their missions.
  jobs[0].profile = 'Cinq ans de Java en production, à l’aise avec Spring Boot et PostgreSQL. Une première expérience de Kubernetes est un plus.';
  jobs[0].offer = 'Télétravail deux jours par semaine, mutuelle prise en charge à 100 %, budget formation annuel.';
  jobs[0].description = composeDescription(jobs[0].missions, jobs[0].profile, jobs[0].offer);
  // EXT-JOB-01: work mode, salary, deadline and number of positions.
  const extras: Partial<Job>[] = [
    { workMode: 'HYBRID', salaryMin: 3200, salaryMax: 4200, applicationDeadline: dayFromNow(24), positions: 2 },
    { workMode: 'HYBRID', salaryMin: 2400, salaryMax: 3200, applicationDeadline: dayFromNow(5) },
    { salaryMin: 900, salaryMax: 900 },
    { salaryMin: 4500 },
    { workMode: 'REMOTE', salaryMin: 3500, salaryMax: 5000, applicationDeadline: dayFromNow(3) },
    { salaryMax: 3000, applicationDeadline: dayFromNow(40) },
    { workMode: 'REMOTE', salaryMin: 2800, salaryMax: 3600 },
    { workMode: 'HYBRID', salaryMin: 1200, salaryMax: 1400, positions: 3 },
    { salaryMin: 5000, salaryMax: 6500, applicationDeadline: dayFromNow(18) },
  ];
  jobs.forEach((j, i) => Object.assign(j, extras[i]));
  // Enriched offers: languages and education; the other offers stay as they were before the feature.
  const enriched: Record<number, Partial<Job>> = {
    1: { requiredLanguages: [{ language: 'Français', minLevel: 'B2' }, { language: 'Anglais', minLevel: 'C1' }], minEducation: 'BAC_5', startDate: dayFromNow(60) },
    2: { requiredLanguages: [{ language: 'Français', minLevel: 'B1' }], minEducation: 'BAC_3', startDate: dayFromNow(35) },
    3: { startDate: dayFromNow(45), durationMonths: 6 },
    5: { requiredLanguages: [{ language: 'Anglais', minLevel: 'B2' }], minEducation: 'BAC_5' },
    6: { startDate: dayFromNow(50), durationMonths: 12 },
    8: { minEducation: 'BAC_3', startDate: dayFromNow(75), durationMonths: 24 },
  };
  // The two offers show both cases: a cover and benefits of their own, or those of the company.
  jobs[4].coverUrl = `/api/v1/jobs/${jobs[4].id}/cover?v=1`;
  const covers = { [jobs[4].id]: new URL(coverImage, location.origin).href };
  jobs[4].benefits = ['Télétravail', 'Formation', 'Congés supplémentaires'];
  jobs[2].benefits = ['Transport', 'Tickets restaurant'];
  const topics: [category: JobCategory, ...tags: string[]][] = [
    ['IT', 'backend', 'microservices'],
    ['IT', 'frontend', 'accessibilité'],
    ['IT', 'cloud', 'automatisation'],
  ];
  topics.forEach(([category, ...tags], i) => Object.assign(jobs[i], { category, tags }));
  Object.assign(jobs[4], { category: 'DATA', tags: ['data', 'temps réel', 'industrie'] });
  Object.assign(jobs[7], { tags: ['industrie'] });
  const steps = (...list: [name: string, duration: string | null, stage: RecruitmentStage][]) =>
    list.map(([name, duration, stage]) => ({ name, duration, stage }));
  jobs[0].recruitmentSteps = steps(
    ['Étude du dossier', 'sous 5 jours', 'IN_REVIEW'],
    ['Échange téléphonique', '20 min', 'INTERVIEW'],
    ['Entretien technique', '1 h', 'INTERVIEW'],
    ['Proposition', 'sous 1 semaine', 'ACCEPTED'],
  );
  jobs[4].recruitmentSteps = steps(
    ['Présélection', 'sous 3 jours', 'IN_REVIEW'],
    ['Entretien avec le lead data', '45 min', 'INTERVIEW'],
    ['Cas pratique', '2 h', 'INTERVIEW'],
    ['Offre', null, 'ACCEPTED'],
  );
  jobs[5].recruitmentSteps = steps(['Lecture du CV', null, 'IN_REVIEW'], ['Visite de site', 'une demi-journée', 'INTERVIEW'], ['Décision', null, 'ACCEPTED']);
  Object.entries(enriched).forEach(([n, fields]) => Object.assign(jobs[Number(n) - 1], fields));
  const [backend, frontend, , , dataEng, devops, android] = jobs;

  const apps: Application[] = [];
  const PATHS: Record<ApplicationStatus, ApplicationStatus[]> = {
    RECEIVED: ['RECEIVED'],
    IN_REVIEW: ['RECEIVED', 'IN_REVIEW'],
    INTERVIEW: ['RECEIVED', 'IN_REVIEW', 'INTERVIEW'],
    ACCEPTED: ['RECEIVED', 'IN_REVIEW', 'INTERVIEW', 'ACCEPTED'],
    REJECTED: ['RECEIVED', 'IN_REVIEW', 'INTERVIEW', 'REJECTED'],
    WITHDRAWN: ['RECEIVED', 'WITHDRAWN'],
  };
  const apply = (n: number, candidateId: string, j: Job, status: ApplicationStatus, appliedAt: string, actor: string) => {
    const p = profiles.find((x) => x.id === candidateId);
    const start = new Date(T(appliedAt)).getTime();
    apps.push({
      id: APPLICATION_IDS[n - 1],
      jobId: j.id,
      candidateId,
      status,
      matchScore: p ? computeMatch(p, j) : null,
      appliedAt: T(appliedAt),
      statusHistory: PATHS[status].map((s, i) => ({
        status: s,
        changedAt: new Date(start + i * 2.5 * 86400000).toISOString(),
        changedBy: i === 0 || s === 'WITHDRAWN' ? candidateId : actor,
        message: null,
      })),
      coverLetter: null,
      interview: null,
      notesCount: null,
      averageRating: null,
    });
  };

  const [, skander, nour, malek, ines, yassine] = profiles.map((p) => p.id);
  apply(1, skander, backend, 'INTERVIEW', '2026-10-02', recruiter.id);
  apply(2, nour, backend, 'IN_REVIEW', '2026-10-03', recruiter.id);
  apply(3, malek, backend, 'IN_REVIEW', '2026-10-04', recruiter.id);
  apply(4, ines, backend, 'RECEIVED', '2026-10-08', recruiter.id);
  apply(5, yassine, backend, 'ACCEPTED', '2026-10-01', recruiter.id);
  apply(6, deletedId, backend, 'RECEIVED', '2026-10-05', recruiter.id);
  apply(7, ines, frontend, 'IN_REVIEW', '2026-10-07', recruiter.id);
  apply(8, nour, frontend, 'RECEIVED', '2026-10-09', recruiter.id);
  apply(9, amira.id, dataEng, 'INTERVIEW', '2026-09-29', kerkennahRecruiter.id);
  apply(10, amira.id, devops, 'RECEIVED', '2026-10-11', recruiter.id);
  apply(11, amira.id, android, 'REJECTED', '2026-09-21', recruiter.id);

  // BE-DASH-06: where each candidate found the offer; the last ones were made before it was recorded.
  const found: ApplicationSource[] = ['CAREER_SITE', 'PLATFORM', 'PLATFORM', 'JOB_ALERT', 'REFERRAL', 'SHARED_LINK', 'CAREER_SITE', 'PLATFORM', 'INVITATION'];
  found.forEach((source, i) => (apps[i].source = source));

  // EXT-APP-01 / EXT-APP-02: cover letters, messages to the candidate and planned interviews.
  const byNumber = (n: number) => apps[n - 1];
  byNumber(1).coverLetter =
    'Je suis le suivi de conteneurs en temps réel depuis cinq ans chez Cap Bon Logistics : votre projet de découpage en services sur Kubernetes est exactement ce que je veux faire ensuite.';
  byNumber(1).interview = {
    scheduledAt: atFromNow(2, 9),
    durationMinutes: 60,
    mode: 'ON_SITE',
    location: 'Carthage Fret, Les Berges du Lac, 3e étage',
    status: 'CONFIRMED',
    slots: [
      { id: '7c1e0b2a-3d4f-4a5b-8c6d-000000000101', startsAt: atFromNow(2, 9) },
      { id: '7c1e0b2a-3d4f-4a5b-8c6d-000000000102', startsAt: atFromNow(3, 14) },
    ],
    proposedBy: recruiter.id,
  };
  byNumber(1).statusHistory[2].message = 'Votre expérience Kafka nous intéresse : rencontrons-nous avec l’équipe technique.';
  byNumber(2).coverLetter = 'Développeuse full-stack, je souhaite me concentrer sur le backend Spring Boot.';
  byNumber(5).statusHistory[3].message = 'Bienvenue dans l’équipe ! Les RH vous contactent pour la suite.';
  byNumber(9).coverLetter = 'Mon expérience PostgreSQL et Python me prépare aux pipelines de vos clients industriels.';
  // BE-INT-01/02: slots proposed to the demo candidate, who can confirm one and download the .ics.
  byNumber(9).interview = {
    scheduledAt: null,
    durationMinutes: 45,
    mode: 'VIDEO',
    location: 'https://meet.demo.tn/kerkennah-data-engineer',
    status: 'PROPOSED',
    slots: [
      { id: '7c1e0b2a-3d4f-4a5b-8c6d-000000000901', startsAt: atFromNow(4, 13) },
      { id: '7c1e0b2a-3d4f-4a5b-8c6d-000000000902', startsAt: atFromNow(5, 9) },
      { id: '7c1e0b2a-3d4f-4a5b-8c6d-000000000903', startsAt: atFromNow(6, 15) },
    ],
    proposedBy: kerkennahRecruiter.id,
  };
  byNumber(9).statusHistory[2].message = 'Entretien technique de 45 minutes avec notre lead data.';
  byNumber(11).statusHistory[3].message = 'Nous avons retenu un profil avec plus d’expérience Kotlin. Merci pour votre intérêt.';

  // EXT-APP-03: team notes, never shown to the candidate.
  const note = (id: string, n: number, authorId: string, content: string, rating: number | null, at: string): ApplicationNote => ({
    id,
    applicationId: byNumber(n).id,
    authorId,
    content,
    rating,
    createdAt: `${at}Z`,
  });
  const notes: ApplicationNote[] = [
    note('5f0d2c55-1a1e-4b52-9a3e-2c7b6c1d0a01', 1, recruiter.id, 'Très bon échange téléphonique, solide sur Kafka et la supervision.', 5, '2026-10-06T10:15:00'),
    note('5f0d2c55-1a1e-4b52-9a3e-2c7b6c1d0a02', 1, recruiter.id, 'À challenger sur Kubernetes en entretien.', 4, '2026-10-06T10:20:00'),
    note('5f0d2c55-1a1e-4b52-9a3e-2c7b6c1d0a03', 2, recruiter.id, 'Profil full-stack, motivation backend à vérifier.', 3, '2026-10-07T15:00:00'),
    note('5f0d2c55-1a1e-4b52-9a3e-2c7b6c1d0a04', 3, recruiter.id, 'Junior mais très bonnes bases Spring.', null, '2026-10-08T11:30:00'),
  ];

  const audit: AuditLogEntry[] = [
    ['PROFILE_VIEWED', 'CandidateProfile', skander, recruiter.id, '2026-10-03T13:04:00Z'],
    ['CV_VIEWED', 'CandidateProfile', skander, recruiter.id, '2026-10-03T13:05:00Z'],
    ['APPLICATION_STATUS_CHANGED', 'Application', apps[0].id, recruiter.id, '2026-10-07T09:30:00Z'],
    ['APPLICATION_STATUS_CHANGED', 'Application', apps[1].id, recruiter.id, '2026-10-07T09:35:00Z'],
    ['PROFILE_VIEWED', 'CandidateProfile', nour, recruiter.id, '2026-10-12T11:11:00Z'],
    ['CV_VIEWED', 'CandidateProfile', nour, recruiter.id, '2026-10-12T11:12:00Z'],
    ['APPLICATION_STATUS_CHANGED', 'Application', apps[4].id, recruiter.id, '2026-10-13T15:20:00Z'],
    ['JOB_MODERATED', 'Job', jobs[3].id, accounts[2].id, '2026-10-14T10:00:00Z'],
    ['USER_STATUS_CHANGED', 'Account', accounts[5].id, accounts[2].id, '2026-10-15T16:31:00Z'],
    ['PROFILE_VIEWED', 'CandidateProfile', malek, recruiter.id, '2026-10-16T08:40:00Z'],
    ['PROFILE_VIEWED', 'CandidateProfile', ines, recruiter.id, '2026-10-17T14:02:00Z'],
    ['CV_VIEWED', 'CandidateProfile', ines, recruiter.id, '2026-10-17T14:03:00Z'],
  ].map(([action, resourceType, resourceId, actorId, timestamp], i) => ({
    id: AUDIT_IDS[i],
    action,
    resourceType,
    resourceId,
    actorId,
    timestamp,
  }));

  return {
    version: DB_VERSION,
    importedCvs: [],
    featureSwitches: {},
    announcements: [],
    aiUsage: aiUsage(),
    callNotes: [backendCallNotes(byNumber(5)), mobileCallNotes(byNumber(11))],
    referenceRequests: [
      { applicationId: APPLICATION_IDS[0], candidateId: skander, companyName: fret.name, wanted: 2, requestedAt: atFromNow(-5, 9) },
      { applicationId: APPLICATION_IDS[8], candidateId: amira.id, companyName: kerkennah.name, wanted: 2, requestedAt: atFromNow(-1, 9) },
    ],
    references: [
      {
        id: '2b9d4e60-7c15-4a83-9f0e-0c5f4d2e0301', applicationId: APPLICATION_IDS[0], name: 'Hela Mansour', email: 'hela.mansour@demo.tn', relation: 'MANAGER',
        workedAt: 'Sahel Logistique', sentAt: atFromNow(-4, 9), answeredAt: atFromNow(-3, 14), refused: false,
        answer: {
          ratings: { SKILLS: 5, RELIABILITY: 4, TEAMWORK: 5 },
          strengths: 'Il a repris seul notre service de suivi des colis et l’a rendu stable en deux mois.',
          improvements: 'Demander de l’aide plus tôt quand un sujet bloque.',
          workAgain: 'YES',
        },
      },
      {
        id: '2b9d4e60-7c15-4a83-9f0e-0c5f4d2e0302', applicationId: APPLICATION_IDS[0], name: 'Karim Jlassi', email: 'karim.jlassi@demo.tn', relation: 'COLLEAGUE',
        workedAt: 'Sahel Logistique', sentAt: atFromNow(-4, 9), answeredAt: null, refused: false, answer: null,
      },
    ],
    mentors: [
      {
        userId: recruiter.id,
        headline: 'Responsable recrutement, profils tech',
        bio: 'Je lis des CV tous les jours depuis dix ans. Je vous dis franchement ce qu’un recruteur retient du vôtre, et comment préparer la suite.',
        topics: ['CV', 'Négociation', 'Reconversion'],
        active: true,
      },
      {
        userId: kerkennahRecruiter.id,
        headline: 'Data engineer passée au recrutement',
        bio: 'J’ai fait passer plus de cent entretiens techniques. Je peux jouer le recruteur et vous donner mon retour juste après.',
        topics: ['Entretien technique', 'Data', 'Premier emploi'],
        active: true,
      },
    ],
    mentoringSessions: mentoringSessions(recruiter.id, kerkennahRecruiter.id, amira.id),
    campaigns: [
      {
        id: '6a1c0f7e-2f0b-4c0a-9a57-0c5f4d2e0101',
        companyId: fret.id,
        listName: 'Développeurs Java',
        tag: null,
        jobId: jobs[0].id,
        subject: 'Un poste backend à Tunis',
        message: 'Bonjour {prenom},\n\nVotre profil nous avait plu. Nous ouvrons un poste backend en CDI, avec deux jours de télétravail. Seriez-vous partant·e pour en parler ?',
        sentAt: atFromNow(-9, 9),
        recipients: profiles.slice(0, 4).map((p, i) => ({
          id: `6a1c0f7e-2f0b-4c0a-9a57-0c5f4d2e011${i}`,
          candidateId: p.id,
          readAt: i === 1 || i === 2 ? atFromNow(-8, 10) : null,
          reply: i === 1 ? ('INTERESTED' as const) : i === 2 ? ('DECLINED' as const) : null,
          replyText: i === 1 ? 'Oui, avec plaisir. Je suis disponible à partir de janvier.' : null,
          repliedAt: i === 1 || i === 2 ? atFromNow(-8, 10) : null,
        })),
      },
    ],
    careerPaths: {},
    accounts,
    emailVerifications: [],
    pendingApplications: [],
    tracked: trackedOffers(accounts.find((a) => a.email === DEMO_ACCOUNTS.candidate)!.id),
    profiles,
    deletedCandidates: [deletedId],
    companies,
    jobs,
    applications: apps,
    audit,
    cvFiles: Object.fromEntries(profiles.map((p) => [p.id, `CV-${p.firstName}-${p.lastName}.pdf`])),
    cvUploadedAt: {},
    covers,
    photos: {},
    alerts: [],
    templates: [],
    talentLists: [],
    jobInvitations: [],
    tests: {},
    testAttempts: [],
    messages: [],
    messageTemplates: [
      {
        id: '6a1c0f7e-2f0b-4c0a-9a57-0c5f4d2e0001',
        companyId: fret.id,
        name: 'Convocation à un entretien',
        content: 'Bonjour {prenom},\n\nVotre candidature pour « {offre} » nous intéresse. Choisissez un créneau dans votre espace pour en parler.',
        updatedAt: '2026-10-05T09:00:00Z',
      },
      {
        id: '6a1c0f7e-2f0b-4c0a-9a57-0c5f4d2e0002',
        companyId: fret.id,
        name: 'Refus après étude du dossier',
        content: 'Bonjour {prenom},\n\nMerci pour votre candidature à « {offre} ». Nous avançons avec des profils plus proches du besoin et vous souhaitons une belle suite.',
        updatedAt: '2026-10-05T09:10:00Z',
      },
    ],
    // One request waits in the demo company, on the application of Malek.
    humanReviews: [
      {
        id: '9b1e4a52-6c3d-4f0e-8a77-0c5f4d2e0001',
        applicationId: byNumber(3).id,
        candidateId: malek,
        reason: 'Mon projet de fin d’études était en Spring Boot, mais le score ne semble pas en tenir compte.',
        requestedAt: '2026-10-09T09:30:00Z',
        answeredAt: null,
        answeredBy: null,
        outcome: null,
        message: null,
      },
    ],
    offerTemplates: [
      { id: '2e5b7c10-4d1f-4a3b-9c21-0c5f4d2e0001', companyId: fret.id, name: 'Lettre standard', content: DEFAULT_LETTER, updatedAt: '2026-10-05T09:20:00Z' },
    ],
    offerLetters: [demoOffer(byNumber(5), fret, recruiter.id)],
    onboardingTemplates: {},
    onboardings: [],
    hiringFiles: {},
    firstInterviewSetups: { [backend.id]: FIRST_INTERVIEW, [devops.id]: FIRST_INTERVIEW },
    firstInterviews: [answeredInterview(byNumber(3), backend), firstInterview(byNumber(10), devops)],
    jobReports: [],
    faq: [
      {
        id: '7c2d0f7e-2f0b-4c0a-9a57-0c5f4d2e0001',
        question: 'Comment mon score de compatibilité est-il calculé ?',
        answer: 'Il compare vos compétences, votre expérience, vos langues et votre formation à ce que demande l’offre. Ouvrez « Voir mon score expliqué » sur une offre pour lire le détail de chaque critère.',
        updatedAt: '2026-10-05T09:00:00Z',
      },
      {
        id: '7c2d0f7e-2f0b-4c0a-9a57-0c5f4d2e0002',
        question: 'Puis-je retirer une candidature ?',
        answer: 'Oui, tant qu’aucune décision n’est prise : ouvrez « Mes candidatures », puis « Retirer ».',
        updatedAt: '2026-10-05T09:00:00Z',
      },
      {
        id: '7c2d0f7e-2f0b-4c0a-9a57-0c5f4d2e0003',
        question: 'Comment supprimer mon compte et mes données ?',
        answer: 'Dans « Mon profil », la section sur vos données permet de télécharger une copie complète puis de supprimer le compte.',
        updatedAt: '2026-10-05T09:00:00Z',
      },
    ],
    supportRequests: [],
    events: [
      {
        id: '3d7a5c10-8f1b-4a7e-b1f5-6b0c2e4d0001',
        companyId: companies[0].id,
        companyName: companies[0].name,
        title: 'Job dating développeurs',
        description: 'Trois entretiens de dix minutes avec l’équipe, puis une visite du terminal.',
        startsAt: `${dayFromNow(14)}T13:00:00.000Z`,
        location: 'Rue du Lac Léman, Les Berges du Lac, Tunis',
        onlineUrl: null,
        capacity: 20,
        jobIds: [backend.id],
        cancelled: false,
        registrations: [],
      },
    ],
    twoFactor: {},
    apiKeys: [],
    webhooks: {},
    portfolios: {},
    referrals: [],
    recruiterSettings: {},
    savedJobs: [
      { candidateId: amira.id, jobId: backend.id, savedAt: '2026-10-12T08:00:00Z' },
      { candidateId: amira.id, jobId: jobs[8].id, savedAt: '2026-10-14T18:30:00Z' },
    ],
    notes,
    // BE-INT-03: the confirmed interview of application 1 already has one evaluation.
    pipelines: {},
    evaluations: [
      {
        id: '5f0d2c55-1a1e-4b52-9a3e-2c7b6c1d0b01',
        applicationId: byNumber(1).id,
        authorId: recruiter.id,
        scores: { TECHNICAL_SKILLS: 4, COMMUNICATION: 5, MOTIVATION: 5, CULTURE_FIT: 4 },
        opinion: 'Pré-entretien téléphonique très convaincant : Kafka maîtrisé, Kubernetes à approfondir avec l’équipe.',
        recommendation: 'FAVORABLE',
        createdAt: '2026-10-09T16:00:00Z',
        updatedAt: '2026-10-09T16:00:00Z',
      },
    ],
    // BE-COMP-06: a published review, one waiting for moderation, and the finished application 11 still to be reviewed.
    reviews: [
      {
        id: '3d7a2f10-51c4-4a6e-8a39-6f0b9d1e0001',
        applicationId: byNumber(5).id,
        candidateId: byNumber(5).candidateId,
        companyId: fret.id,
        ratings: { PROCESS: 4, COMMUNICATION: 5, TRANSPARENCY: 4, WELCOME: 5 },
        comment: 'Trois échanges, un retour après chacun, et le salaire annoncé dès le premier appel.',
        status: 'PUBLISHED',
        createdAt: '2026-10-12T10:00:00Z',
        reportedAt: null,
        reportReason: null,
        moderatedAt: '2026-10-12T14:00:00Z',
        moderationReason: null,
      },
      {
        id: '3d7a2f10-51c4-4a6e-8a39-6f0b9d1e0002',
        // An application older than the demo data.
        applicationId: '3d7a2f10-51c4-4a6e-8a39-6f0b9d1e0102',
        candidateId: nour,
        companyId: kerkennah.id,
        ratings: { PROCESS: 3, COMMUNICATION: 2, TRANSPARENCY: 4, WELCOME: 4 },
        comment: 'Cas pratique intéressant, mais trois semaines sans nouvelles avant la réponse.',
        status: 'PENDING',
        createdAt: '2026-10-13T09:30:00Z',
        reportedAt: null,
        reportReason: null,
        moderatedAt: null,
        moderationReason: null,
      },
    ],
    recruiterProfiles: [
      {
        id: recruiter.id,
        firstName: 'Sami',
        lastName: 'Haddad',
        photoUrl: null,
        jobTitle: 'Responsable recrutement',
        phone: '+216 71 960 412',
        linkedinUrl: 'https://www.linkedin.com/in/sami-haddad-demo',
        bio: 'Je recrute les équipes tech et opérations de Carthage Fret depuis 2021.',
        createdAt: T('2026-08-20'),
        updatedAt: T('2026-08-20'),
      },
      {
        id: kerkennahRecruiter.id,
        firstName: 'Rim',
        lastName: 'Ayadi',
        photoUrl: null,
        jobTitle: 'Talent acquisition',
        phone: null,
        linkedinUrl: null,
        bio: null,
        createdAt: T('2026-08-22'),
        updatedAt: T('2026-08-22'),
      },
    ],
    invitations: [
      {
        id: '0b8a3c0e-5f1d-4b7e-9d52-0a8c5e6f7a11',
        companyId: fret.id,
        token: 'demo-invitation-token',
        email: 'nouveau.recruteur@demo.tn',
        status: 'PENDING',
        createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
        expiresAt: new Date(Date.now() + 5 * 86400000).toISOString(),
      },
    ],
  };
}

/** Entretien transcrit, les prises de parole espacées comme dans la vraie vie. */
function transcribed(application: Application, jobTitle: string, daysAgo: number, said: [speaker: 'company' | 'candidate', text: string][]): StoredCallNotes {
  const start = Date.parse(atFromNow(-daysAgo, 10));
  return {
    applicationId: application.id,
    round: 1,
    jobId: application.jobId,
    candidateId: application.candidateId,
    jobTitle,
    status: 'AGREED',
    agreedAt: new Date(start - 60_000).toISOString(),
    deleteAfter: new Date(start + 180 * 86_400_000).toISOString(),
    passages: said.map(([speaker, text], i) => ({
      id: `${application.id.slice(0, 24)}${(0xca11000000 + i).toString(16).padStart(12, '0')}`,
      candidate: speaker === 'candidate',
      text,
      saidAt: new Date(start + (i + 1) * 45_000).toISOString(),
    })),
    draft: null,
  };
}

function backendCallNotes(application: Application): StoredCallNotes {
  const notes = transcribed(application, 'Développeur backend', 6, [
    ['company', 'Bonjour et merci d’être là. Pouvez-vous me parler d’un service que vous avez mis en production ?'],
    ['candidate', 'Oui. J’ai repris le service de suivi des livraisons, écrit en Java avec Spring Boot.'],
    ['candidate', 'Il tombait chaque lundi matin. J’ai trouvé une requête sans index et j’ai ajouté un cache, et le temps de réponse est passé de quatre secondes à trois cents millisecondes.'],
    ['company', 'Comment avez-vous vérifié que le problème était bien réglé ?'],
    ['candidate', 'J’ai écrit un test de charge qui rejoue le trafic du lundi, puis nous avons suivi les temps de réponse pendant deux semaines.'],
    ['company', 'Racontez-moi un désaccord avec un collègue.'],
    ['candidate', 'Un collègue voulait tout réécrire. Je lui ai proposé de comparer les deux solutions sur un seul écran, et nous avons gardé l’existant ensemble.'],
    ['company', 'Pourquoi avez-vous envie de nous rejoindre ?'],
    ['candidate', 'Je veux travailler sur des produits logistiques utilisés tous les jours, et votre équipe déploie chaque semaine.'],
    ['candidate', 'Est-ce que l’équipe fait des astreintes le week-end ?'],
  ]);
  const quote = (at: number, text = notes.passages[at].text) => ({ text, passage: notes.passages[at].id });
  notes.draft = {
    points: [
      {
        question: 'Pouvez-vous me parler d’un service que vous avez mis en production ?',
        summary: 'A repris un service Java de suivi des livraisons et ramené son temps de réponse de quatre secondes à trois cents millisecondes.',
        quote: quote(2, 'J’ai trouvé une requête sans index et j’ai ajouté un cache, et le temps de réponse est passé de quatre secondes à trois cents millisecondes.'),
      },
      { question: notes.passages[3].text, summary: 'A vérifié la correction avec un test de charge, puis un suivi de deux semaines.', quote: quote(4) },
      { question: notes.passages[5].text, summary: 'A réglé un désaccord en comparant les deux solutions sur un seul écran.', quote: quote(6, 'Je lui ai proposé de comparer les deux solutions sur un seul écran, et nous avons gardé l’existant ensemble.') },
      { question: notes.passages[7].text, summary: null, quote: quote(8) },
    ],
    criteria: [
      { key: 'TECHNICAL_SKILLS', label: 'Compétences techniques', evidence: [quote(1, 'J’ai repris le service de suivi des livraisons, écrit en Java avec Spring Boot.'), quote(4)] },
      { key: 'COMMUNICATION', label: 'Communication', evidence: [] },
      { key: 'MOTIVATION', label: 'Motivation', evidence: [quote(8)] },
      { key: 'CULTURE_FIT', label: 'Adéquation culturelle', evidence: [quote(6, 'Je lui ai proposé de comparer les deux solutions sur un seul écran, et nous avons gardé l’existant ensemble.')] },
    ],
    asked: [quote(9)],
    leftOut: 0,
    engine: 'rules',
    preparedAt: atFromNow(-6, 11),
    passages: notes.passages.length,
  };
  return notes;
}

function mobileCallNotes(application: Application): StoredCallNotes {
  const notes = transcribed(application, 'Développeur mobile', 8, [
    ['company', 'Quelle application mobile avez-vous publiée récemment ?'],
    ['candidate', 'Une application de covoiturage pour mon université, avec React Native. Nous étions trois, et elle compte six cents utilisateurs.'],
    ['company', 'Et en Kotlin, qu’avez-vous fait ?'],
    ['candidate', 'Seulement un petit module pour les notifications. J’apprends encore, je suis un cours en ligne le soir.'],
  ]);
  const quote = (at: number, text: string) => ({ text, passage: notes.passages[at].id });
  notes.draft = {
    points: [
      { question: notes.passages[0].text, summary: 'A publié avec deux camarades une application de covoiturage en React Native, utilisée par six cents personnes.', quote: quote(1, 'Nous étions trois, et elle compte six cents utilisateurs.') },
      { question: notes.passages[2].text, summary: 'A écrit un petit module de notifications en Kotlin et suit un cours en ligne.', quote: quote(3, 'Seulement un petit module pour les notifications.') },
    ],
    criteria: [
      { key: 'TECHNICAL_SKILLS', label: 'Compétences techniques', evidence: [quote(3, 'Seulement un petit module pour les notifications.')] },
      { key: 'COMMUNICATION', label: 'Communication', evidence: [] },
      { key: 'MOTIVATION', label: 'Motivation', evidence: [quote(3, 'J’apprends encore, je suis un cours en ligne le soir.')] },
      { key: 'CULTURE_FIT', label: 'Adéquation culturelle', evidence: [] },
    ],
    asked: [],
    leftOut: 0,
    engine: 'rules',
    preparedAt: atFromNow(-8, 11),
    passages: notes.passages.length,
  };
  return notes;
}
