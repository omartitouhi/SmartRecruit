import type { JobCreateRequest } from '../api/jobs';
import { FIXED_TERM_CONTRACTS, type ContractType, type EducationLevel, type Job, type JobCategory, type JobSkill } from '../types';
import { isoDay } from './format';
import { isoToLocalInput, localInputToIso } from './interview';
import { BENEFIT_MAX, listIssue, MAX_BENEFITS, MAX_TAGS, TAG_MAX } from './offerLists';
import { editableSteps, toStepDrafts, toSteps, type StepDraft } from './recruitment';

/** Tous les champs du formulaire d'offre, y compris ceux facultatifs à la création (EXT-JOB-01). */
export type JobFormValues = Required<JobCreateRequest>;

export const EMPTY_JOB: JobFormValues = {
  title: '',
  missions: '',
  profile: null,
  offer: null,
  requiredSkills: [],
  experienceLevel: 'INTERMEDIATE',
  contractType: 'CDI',
  location: '',
  siteId: null,
  workMode: 'ON_SITE',
  salaryMin: null,
  salaryMax: null,
  applicationDeadline: null,
  positions: 1,
  requiredLanguages: [],
  minEducation: null,
  startDate: null,
  durationMonths: null,
  recruitmentSteps: [],
  category: null,
  tags: [],
  benefits: [],
  anonymous: false,
  screeningQuestions: [],
  contactRecruiterId: null,
  publishAt: null,
};

/**
 * An offer saved before EXT-JOB-01 may lack the new fields: they read as their defaults. Before BE-JOB-17
 * it only had a description (read as the missions); before BE-JOB-18 its skills were mandatory, weight 3.
 */
export const toDraft = (job: Job): JobFormValues => ({
  title: job.title,
  missions: job.missions || job.description,
  profile: job.profile ?? null,
  offer: job.offer ?? null,
  requiredSkills: job.requiredSkills.map((s) => ({ ...s, minLevel: s.minLevel ?? null })),
  experienceLevel: job.experienceLevel,
  contractType: job.contractType,
  location: job.location,
  siteId: job.siteId ?? null,
  workMode: job.workMode ?? 'ON_SITE',
  salaryMin: job.salaryMin ?? null,
  salaryMax: job.salaryMax ?? null,
  applicationDeadline: job.applicationDeadline ?? null,
  positions: job.positions ?? 1,
  requiredLanguages: job.requiredLanguages ?? [],
  minEducation: job.minEducation ?? null,
  startDate: job.startDate ?? null,
  durationMonths: job.durationMonths ?? null,
  recruitmentSteps: editableSteps(job.recruitmentSteps),
  category: job.category ?? null,
  tags: job.tags ?? [],
  benefits: job.benefits ?? [],
  anonymous: job.anonymous ?? false,
  screeningQuestions: job.screeningQuestions ?? [],
  contactRecruiterId: job.contactRecruiterId ?? null,
  publishAt: job.publishAt ?? null,
});

/** Un CDI ou un freelance n'a pas de durée : le champ est masqué et vidé. */
export const hasDuration = (contract: ContractType) => FIXED_TERM_CONTRACTS.includes(contract);

export const MAX_LANGUAGES = 10;

const SALARY_MAX = 1_000_000;
const TEXT_MAX = 20000;

/** BE-JOB-17 — titres des sections, tels qu'affichés et tels que concaténés dans `description` par le serveur. */
export const JOB_SECTIONS = [
  { key: 'missions', title: 'Missions' },
  { key: 'profile', title: 'Profil recherché' },
  { key: 'offer', title: 'Ce que nous offrons' },
] as const;

/** Sections d'une offre à afficher ; une offre antérieure à BE-JOB-17 n'a que sa description (lue comme missions). */
export function jobSections(job: Pick<Job, 'description'> & Partial<Pick<Job, 'missions' | 'profile' | 'offer'>>) {
  const text = { missions: job.missions || job.description, profile: job.profile, offer: job.offer };
  return JOB_SECTIONS.map((s) => ({ ...s, text: text[s.key]?.trim() ?? '' })).filter((s) => s.text);
}

/** Même concaténation que job-service : les missions seules, sinon chaque section sous son titre. */
export function composeDescription(missions: string, profile?: string | null, offer?: string | null) {
  const extra = [
    profile?.trim() ? `Profil recherché\n${profile}` : '',
    offer?.trim() ? `Ce que nous offrons\n${offer}` : '',
  ].filter(Boolean);
  return extra.length ? [`Missions\n${missions}`, ...extra].join('\n\n') : missions;
}

/** BE-JOB-18 — poids par défaut et échelle des niveaux minimums. */
export const DEFAULT_SKILL_WEIGHT = 3;
export const SKILL_LEVEL_LABEL: Record<number, string> = {
  1: 'Notions',
  2: 'Débutant',
  3: 'Intermédiaire',
  4: 'Avancé',
  5: 'Expert',
};

/** Compétence ajoutée par son nom seul : obligatoire, poids 3, sans niveau minimum. */
export const skillOf = (name: string): JobSkill => ({ name, mandatory: true, weight: DEFAULT_SKILL_WEIGHT, minLevel: null });

/** Numbers are typed as text so that an empty field stays empty (and « 12abc » can be reported). */
export interface JobFormState
  extends Omit<
    JobFormValues,
    'salaryMin' | 'salaryMax' | 'positions' | 'applicationDeadline' | 'profile' | 'offer' | 'minEducation' | 'startDate' | 'durationMonths' | 'recruitmentSteps' | 'category' | 'publishAt'
  > {
  profile: string;
  offer: string;
  salaryMin: string;
  salaryMax: string;
  positions: string;
  applicationDeadline: string;
  minEducation: EducationLevel | '';
  startDate: string;
  durationMonths: string;
  recruitmentSteps: StepDraft[];
  category: JobCategory | '';
  /** Heure locale, telle que la donne `datetime-local`. */
  publishAt: string;
}

export const toFormState = (v: JobFormValues): JobFormState => ({
  ...v,
  profile: v.profile ?? '',
  offer: v.offer ?? '',
  salaryMin: v.salaryMin === null ? '' : String(v.salaryMin),
  salaryMax: v.salaryMax === null ? '' : String(v.salaryMax),
  positions: String(v.positions),
  applicationDeadline: v.applicationDeadline ?? '',
  minEducation: v.minEducation ?? '',
  startDate: v.startDate ?? '',
  durationMonths: v.durationMonths === null ? '' : String(v.durationMonths),
  recruitmentSteps: toStepDrafts(v.recruitmentSteps),
  category: v.category ?? '',
  publishAt: isoToLocalInput(v.publishAt),
});

const toNumber = (text: string) => (text.trim() === '' ? null : Number(text.trim()));

export const toFormValues = (s: JobFormState): JobFormValues => ({
  ...s,
  profile: s.profile.trim() ? s.profile : null,
  offer: s.offer.trim() ? s.offer : null,
  salaryMin: toNumber(s.salaryMin),
  salaryMax: toNumber(s.salaryMax),
  positions: Number(s.positions),
  applicationDeadline: s.applicationDeadline || null,
  minEducation: s.minEducation || null,
  startDate: s.startDate || null,
  durationMonths: hasDuration(s.contractType) ? toNumber(s.durationMonths) : null,
  recruitmentSteps: toSteps(s.recruitmentSteps),
  category: s.category || null,
  publishAt: s.publishAt ? localInputToIso(s.publishAt) : null,
});

/**
 * Same rules as the API (API_CONTRACTS.md §2, §7.1). The deadline is only checked when it changes, so that
 * editing another field of an offer whose deadline is today keeps working tomorrow.
 */
export function validateJobForm(form: JobFormState, initialDeadline: string | null, today = isoDay(), initialPublishAt = '') {
  const found: Record<string, string> = {};
  if (!form.title.trim()) found.title = 'L’intitulé est obligatoire.';
  if (!form.location.trim()) found.location = 'Le lieu est obligatoire.';
  if (form.missions.trim().length < 20) found.missions = 'Décrivez les missions en quelques lignes (20 caractères au minimum).';
  else if (composeDescription(form.missions, form.profile, form.offer).length > TEXT_MAX) {
    found.missions = 'L’offre complète ne doit pas dépasser 20 000 caractères.';
  }
  if (!form.requiredSkills.length) found.requiredSkills = 'Ajoutez au moins une compétence : elles pèsent le plus dans le score.';
  else if (!form.requiredSkills.some((s) => s.mandatory)) found.requiredSkills = 'Cochez au moins une compétence obligatoire.';
  const positions = Number(form.positions);
  if (!Number.isInteger(positions) || positions < 1 || positions > 100) found.positions = 'Entre 1 et 100 postes.';
  const duration = hasDuration(form.contractType) ? toNumber(form.durationMonths) : null;
  if (duration !== null && (!Number.isInteger(duration) || duration < 1 || duration > 60)) found.durationMonths = 'Entre 1 et 60 mois.';
  form.recruitmentSteps.forEach((step, i) => {
    if (!step.name.trim()) found[`recruitmentSteps[${i}].name`] = 'Nommez cette étape ou retirez-la.';
  });
  form.screeningQuestions.forEach((q, i) => {
    if (!q.text.trim()) found[`screeningQuestions[${i}].text`] = 'Écrivez la question ou retirez-la.';
    else if (q.type === 'CHOICE' && q.options.length < 2) found[`screeningQuestions[${i}].options`] = 'Proposez au moins deux réponses.';
  });
  if (form.publishAt && form.publishAt !== initialPublishAt && new Date(form.publishAt).getTime() <= Date.now()) {
    found.publishAt = 'Choisissez une date et une heure à venir.';
  }
  if (form.publishAt && form.applicationDeadline && form.publishAt.slice(0, 10) > form.applicationDeadline) {
    found.applicationDeadline = 'La clôture doit suivre la date de publication.';
  }
  const tagsIssue = listIssue(form.tags, MAX_TAGS, TAG_MAX);
  if (tagsIssue) found.tags = tagsIssue;
  const benefitsIssue = listIssue(form.benefits, MAX_BENEFITS, BENEFIT_MAX);
  if (benefitsIssue) found.benefits = benefitsIssue;
  const min = toNumber(form.salaryMin);
  const max = toNumber(form.salaryMax);
  const badSalary = (n: number | null) => n !== null && (!Number.isInteger(n) || n < 0 || n > SALARY_MAX);
  if (badSalary(min)) found.salaryMin = 'Un montant entier entre 0 et 1 000 000.';
  if (badSalary(max)) found.salaryMax = 'Un montant entier entre 0 et 1 000 000.';
  if (!found.salaryMin && !found.salaryMax && min !== null && max !== null && min > max) {
    found.salaryMax = 'Le maximum doit être supérieur ou égal au minimum.';
  }
  if (form.applicationDeadline && form.applicationDeadline !== initialDeadline && form.applicationDeadline < today) {
    found.applicationDeadline = 'Choisissez aujourd’hui ou une date future.';
  }
  return found;
}
