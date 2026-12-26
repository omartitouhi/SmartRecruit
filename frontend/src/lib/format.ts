import type {
  JobCategory,
  AccountStatus,
  ApplicationStatus,
  Availability,
  ContractType,
  EducationLevel,
  ExperienceLevel,
  InterviewMode,
  InterviewStatus,
  InterviewType,
  InvitationStatus,
  JobStatus,
  ReportReason,
  SupportStatus,
  Role,
  WorkMode,
} from '../types';
import { LOCALE } from '../i18n/lang';

export type Tone = 'grey' | 'blue' | 'green' | 'yellow' | 'red';

export const ROLE_LABEL: Record<Role, string> = {
  CANDIDATE: 'Candidat·e',
  RECRUITER: 'Recruteur·se',
  ADMIN: 'Administrateur·rice',
};

export const CONTRACT_LABEL: Record<ContractType, string> = {
  CDI: 'CDI',
  CDD: 'CDD',
  STAGE: 'Stage',
  ALTERNANCE: 'Alternance',
  FREELANCE: 'Freelance',
};

export const LEVEL_LABEL: Record<ExperienceLevel, string> = {
  JUNIOR: 'Junior',
  INTERMEDIATE: 'Confirmé·e',
  SENIOR: 'Senior',
  LEAD: 'Lead',
};

export const CATEGORY_LABEL: Record<JobCategory, string> = {
  IT: 'Informatique',
  DATA: 'Data et IA',
  DESIGN: 'Design',
  MARKETING: 'Marketing et communication',
  SALES: 'Commerce et vente',
  FINANCE: 'Finance et comptabilité',
  HR: 'Ressources humaines',
  LEGAL: 'Juridique',
  ENGINEERING: 'Ingénierie',
  PRODUCTION: 'Production et industrie',
  LOGISTICS: 'Logistique et transport',
  HEALTH: 'Santé',
  EDUCATION: 'Enseignement et formation',
  CUSTOMER_SERVICE: 'Relation client',
  ADMINISTRATION: 'Administration',
  OTHER: 'Autre',
};

export const EDUCATION_LABEL: Record<EducationLevel, string> = {
  BAC: 'Bac',
  BAC_2: 'Bac+2 (BTS, DUT)',
  BAC_3: 'Bac+3 (licence)',
  BAC_5: 'Bac+5 (master, ingénieur)',
  BAC_8: 'Bac+8 (doctorat)',
};

export const WORK_MODE_LABEL: Record<WorkMode, string> = {
  ON_SITE: 'Sur site',
  HYBRID: 'Hybride',
  REMOTE: 'Télétravail',
};

export const INTERVIEW_MODE_LABEL: Record<InterviewMode, string> = {
  VIDEO: 'Visioconférence',
  ON_SITE: 'Sur place',
  PHONE: 'Téléphone',
};

export const INTERVIEW_TYPE_LABEL: Record<InterviewType, string> = {
  HR: 'Entretien RH',
  TECHNICAL: 'Entretien technique',
  MANAGER: 'Entretien avec le manager',
  OTHER: 'Autre entretien',
};

/** État d'un entretien (BE-INT-01/02). */
export const INTERVIEW_STATUS: Record<InterviewStatus, { label: string; tone: Tone }> = {
  PROPOSED: { label: 'Proposé', tone: 'yellow' },
  CONFIRMED: { label: 'Confirmé', tone: 'green' },
  CANCELLED: { label: 'Annulé', tone: 'red' },
};

export const APPLICATION_STATUS: Record<ApplicationStatus, { label: string; tone: Tone }> = {
  RECEIVED: { label: 'Reçue', tone: 'grey' },
  IN_REVIEW: { label: 'En revue', tone: 'blue' },
  INTERVIEW: { label: 'Entretien', tone: 'yellow' },
  ACCEPTED: { label: 'Acceptée', tone: 'green' },
  REJECTED: { label: 'Non retenue', tone: 'red' },
  WITHDRAWN: { label: 'Retirée', tone: 'grey' },
};

export const JOB_STATUS: Record<JobStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Brouillon', tone: 'grey' },
  PUBLISHED: { label: 'Publiée', tone: 'green' },
  CLOSED: { label: 'Clôturée', tone: 'blue' },
  MODERATED: { label: 'Modérée', tone: 'red' },
};

export const ACCOUNT_STATUS: Record<AccountStatus, { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Actif', tone: 'green' },
  DISABLED: { label: 'Désactivé', tone: 'yellow' },
  DELETED: { label: 'Supprimé', tone: 'red' },
};

export const INVITATION_STATUS: Record<InvitationStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'En attente', tone: 'yellow' },
  ACCEPTED: { label: 'Acceptée', tone: 'green' },
  EXPIRED: { label: 'Expirée', tone: 'grey' },
};

/** Disponibilité d'un candidat (BE-USER-13) : « Disponible » est le badge montré aux recruteurs. */
export const AVAILABILITY: Record<Availability, { label: string; tone: Tone; hint: string }> = {
  ACTIVE: { label: 'Disponible', tone: 'green', hint: 'Je cherche activement et peux démarrer rapidement.' },
  OPEN: { label: 'À l’écoute', tone: 'blue', hint: 'Je suis en poste mais ouvert·e aux opportunités.' },
  NOT_AVAILABLE: { label: 'Pas disponible', tone: 'grey', hint: 'Je ne cherche pas pour le moment.' },
};

/** Libellés des actions du journal d'audit (API_CONTRACTS.md §5) ; une action inconnue s'affiche telle quelle. */
export const AUDIT_ACTION_LABEL: Record<string, string> = {
  CV_VIEWED: 'CV consulté',
  PROFILE_VIEWED: 'Profil consulté',
  APPLICATION_STATUS_CHANGED: 'Statut de candidature modifié',
  USER_STATUS_CHANGED: 'Statut de compte modifié',
  JOB_MODERATED: 'Offre modérée',
  INTERVIEW_SCHEDULED: 'Entretien planifié',
  IDENTITY_REVEALED: 'Identité révélée (recrutement anonyme)',
  PIPELINE_UPDATED: 'Étapes de recrutement modifiées',
  APPLICATION_STAGE_CHANGED: 'Changement d’étape',
  APPLICATION_MOVED_BY_RULE: 'Candidature déplacée par une règle',
  AI_INTERVIEW_CONFIGURED: 'Premier entretien réglé',
  AI_INTERVIEW_INVITED: 'Invitation au premier entretien',
  AI_INTERVIEW_CONSENT_GIVEN: 'Accord donné pour un entretien avec l’IA',
  AI_INTERVIEW_REFUSED: 'Entretien sans IA choisi',
  AI_INTERVIEW_CONSENT_WITHDRAWN: 'Accord retiré pour l’entretien avec l’IA',
  AI_INTERVIEW_VIEWED: 'Premier entretien consulté',
  AI_INTERVIEW_RECORDING_PLAYED: 'Enregistrement écouté',
  AI_INTERVIEW_REVIEWED: 'Premier entretien évalué',
  PERSONAL_DATA_EXPORTED: 'Données personnelles exportées',
  ACCOUNT_PURGED_INACTIVE: 'Compte supprimé pour inactivité',
  COMPANY_REVIEW_PUBLISHED: 'Avis publié',
  COMPANY_REVIEW_HIDDEN: 'Avis masqué',
  HUMAN_REVIEW_REQUESTED: 'Revue humaine demandée',
  HUMAN_REVIEW_ANSWERED: 'Revue humaine répondue',
  OFFER_LETTER_SENT: 'Proposition d’embauche envoyée',
  OFFER_LETTER_NEGOTIATED: 'Proposition d’embauche négociée',
  OFFER_LETTER_ACCEPTED: 'Proposition d’embauche acceptée',
  OFFER_LETTER_DECLINED: 'Proposition d’embauche déclinée',
  OFFER_LETTER_WITHDRAWN: 'Proposition d’embauche retirée',
  OFFER_LETTER_SIGNED: 'Proposition d’embauche signée',
  HIRING_DOCUMENT_VIEWED: 'Document d’arrivée consulté',
  FEATURE_ENABLED: 'Fonctionnalité activée',
  FEATURE_DISABLED: 'Fonctionnalité désactivée',
  ANNOUNCEMENT_PUBLISHED: 'Annonce publiée',
  ANNOUNCEMENT_REMOVED: 'Annonce supprimée',
  JOB_REPORTS_DISMISSED: 'Signalements d’offre rejetés',
  SUPPORT_REQUEST_HANDLED: 'Demande au support traitée',
  APPLICATIONS_EXPORTED: 'Candidatures exportées',
  COMPANY_MEMBER_ROLE_CHANGED: 'Rôle d’un membre changé',
  COMPANY_MEMBER_REMOVED: 'Membre retiré de l’entreprise',
  COMPANY_PLAN_CHANGED: 'Abonnement modifié',
  API_KEY_CREATED: 'Clé d’API créée',
  API_KEY_REVOKED: 'Clé d’API révoquée',
};

/** Tranche de score pour le badge de classement (FE-MATCH-02). */
export function scoreBand(score: number): { label: string; tone: Tone } {
  if (score >= 75) return { label: 'Excellent', tone: 'green' };
  if (score >= 50) return { label: 'Bon', tone: 'blue' };
  if (score >= 25) return { label: 'Moyen', tone: 'yellow' };
  return { label: 'Faible', tone: 'red' };
}

/** Libellé de l'action d'un recruteur qui fait passer une candidature à ce statut. */
export const STATUS_ACTION: Partial<Record<ApplicationStatus, string>> = {
  IN_REVIEW: 'Passer en revue',
  INTERVIEW: 'Proposer un entretien',
  ACCEPTED: 'Accepter',
  REJECTED: 'Ne pas retenir',
  WITHDRAWN: 'Retirer ma candidature',
};

const decimal = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat(LOCALE);
const dateLong = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
const dateShort = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });
const dateTime = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const monthYear = new Intl.DateTimeFormat(LOCALE, { month: 'short', year: 'numeric' });

/** Taux d'acceptation : 0.5 ou 50 → « 50 % » (le contrat ne dit pas si c'est une fraction ou un pourcentage). */
export const formatRate = (rate: number) => `${integer.format(Math.round(rate <= 1 ? rate * 100 : rate))} %`;

/** 1_300_000 → « 1,2 Mo » */
export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${decimal.format(bytes / (1024 * 1024))} Mo`;
}

/** 78.5 → « 78,5 » */
export const formatScore = (n: number) => decimal.format(n);
const dollars = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Coût en dollars ; « moins de 0,01 » plutôt que zéro. */
export const formatDollars = (n: number) => (n > 0 && n < 0.01 ? `< ${dollars.format(0.01)}` : dollars.format(n));
export const formatInt = (n: number) => integer.format(n);
export const formatDate = (iso: string | null | undefined) => (iso ? dateLong.format(new Date(iso)) : '—');
export const formatDateShort = (iso: string | null | undefined) => (iso ? dateShort.format(new Date(iso)) : '—');
export const formatDateTime = (iso: string | null | undefined) => (iso ? dateTime.format(new Date(iso)) : '—');

/** « janv. », sous une colonne. */
export const LOCALE_MONTH = new Intl.DateTimeFormat(LOCALE, { month: 'short', timeZone: 'UTC' });

/** « 2022-01 » → « janv. 2022 » */
export function formatYearMonth(ym: string | null | undefined) {
  if (!ym) return 'aujourd’hui';
  const [y, m] = ym.split('-').map(Number);
  return monthYear.format(new Date(y, (m || 1) - 1, 1));
}

/** Initiales pour l'avatar, à partir d'un nom ou d'un email. */
export function initials(source: string) {
  const name = source.split('@')[0].replace(/[._-]+/g, ' ').trim();
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

export function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return `${formatInt(count)} ${count > 1 ? plural : singular}`;
}

/** Salaire brut mensuel en TND : « 2 500 – 3 500 TND / mois », « À partir de… », « Jusqu’à… » ; null sans salaire. */
export function formatSalary(min: number | null | undefined, max: number | null | undefined): string | null {
  const has = (n: number | null | undefined): n is number => typeof n === 'number';
  if (has(min) && has(max)) return min === max ? `${integer.format(min)} TND / mois` : `${integer.format(min)} – ${integer.format(max)} TND / mois`;
  if (has(min)) return `À partir de ${integer.format(min)} TND / mois`;
  if (has(max)) return `Jusqu’à ${integer.format(max)} TND / mois`;
  return null;
}

/** Jour calendaire `YYYY-MM-DD` (UTC) d'aujourd'hui, décalé de `offset` jours. */
export function isoDay(offset = 0, from: Date = new Date()) {
  return new Date(from.getTime() + offset * 86400000).toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` → « 20 novembre 2026 » (lu à midi UTC pour ne jamais changer de jour). */
export const formatDay = (day: string | null | undefined) => (day ? dateLong.format(new Date(`${day}T12:00:00Z`)) : '—');
export const formatDayShort = (day: string | null | undefined) => (day ? dateShort.format(new Date(`${day}T12:00:00Z`)) : '—');

/** Jours restants avant une date limite incluse : 0 = dernier jour, négatif = passée. */
export function daysUntil(day: string, from: Date = new Date()) {
  return Math.round((new Date(`${day}T00:00:00Z`).getTime() - new Date(`${isoDay(0, from)}T00:00:00Z`).getTime()) / 86400000);
}

/** « Jusqu’au 20 nov. », « Dernier jour », « Clôture dépassée » pour une date limite de candidature. */
export function deadlineLabel(day: string | null | undefined, from: Date = new Date()): { label: string; tone: Tone } | null {
  if (!day) return null;
  const left = daysUntil(day, from);
  if (left < 0) return { label: 'Date limite dépassée', tone: 'red' };
  if (left === 0) return { label: 'Dernier jour pour postuler', tone: 'yellow' };
  if (left <= 7) return { label: `Clôture dans ${pluralize(left, 'jour')}`, tone: 'yellow' };
  return { label: `Jusqu’au ${formatDayShort(day)}`, tone: 'grey' };
}

/** 4.5 → « 4,5 jours » */
export const formatDays = (days: number) => `${decimal.format(days)} ${days > 1 ? 'jours' : 'jour'}`;

/** 75 → « 1 h 15 », 30 → « 30 min » */
/** « 14:05 », heure locale. */
export const formatTime = (iso: string) => new Date(iso).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });

/** Chronomètre : « 4:07 », « 1:02:33 ». */
export function formatClock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${pad(s % 60)}`;
}

export function formatDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

const dateTimeLong = new Intl.DateTimeFormat(LOCALE, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});
/** « mardi 18 novembre, 10:00 » */
export const formatDateTimeLong = (iso: string | null | undefined) => (iso ? dateTimeLong.format(new Date(iso)) : '—');

export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  SCAM: 'Arnaque ou demande d’argent',
  DISCRIMINATION: 'Contenu discriminatoire',
  MISLEADING: 'Informations trompeuses',
  INAPPROPRIATE: 'Contenu inapproprié',
  OTHER: 'Autre motif',
};

export const SUPPORT_STATUS: Record<SupportStatus, { label: string; tone: Tone }> = {
  OPEN: { label: 'Ouverte', tone: 'yellow' },
  IN_PROGRESS: { label: 'En cours', tone: 'blue' },
  RESOLVED: { label: 'Résolue', tone: 'green' },
};
