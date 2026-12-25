import { HttpError } from '../../lib/errors';
import { FREE_ACTIVE_OFFERS } from '../../lib/subscription';
import { FIXED_TERM_CONTRACTS, JOB_STATUS_TRANSITIONS, type Job, type RecruitmentStepRequest } from '../../types';
import { isOwner } from '../companies';
import type { Facet, JobCreateRequest, JobSearchParams, JobsApi, ScreeningQuestionRequest } from '../jobs';
import { COVER_MAX_BYTES, coverIssue } from '../../lib/coverRules';
import { CATEGORY_LABEL } from '../../lib/format';
import { siteLocation } from '../../lib/companyPage';
import { composeDescription, MAX_LANGUAGES } from '../../lib/jobForm';
import { BENEFIT_MAX, cleanList, listIssue, MAX_BENEFITS, MAX_TAGS, offerBenefits, sameText, TAG_MAX } from '../../lib/offerLists';
import { defaultStage, MAX_STEPS, RECRUITMENT_STAGES, STEP_DURATION_MAX, STEP_NAME_MAX } from '../../lib/recruitment';
import { LANGUAGE_LEVELS } from '../../lib/skills';
import { judgeOffer } from './preferences';
import { computeMatch } from './scoring';
import {
  assertOwnsJob,
  coverBlobs,
  dataUrlToBlob,
  clone,
  closeExpiredJobs,
  db,
  deadlinePassed,
  delay,
  findJob,
  findProfile,
  now,
  PERSISTED_IMAGE_MAX,
  quotaReached,
  recruiterCompany,
  requireRole,
  requireVerifiedEmail,
  save,
  summary,
  toDataUrl,
  today,
  uuid,
  viewer,
} from './store';

const SALARY_MAX = 1_000_000;
const MAX_QUESTIONS = 5;
export const MAX_SAVED_JOBS = 200;
const WORK_MODES = ['ON_SITE', 'HYBRID', 'REMOTE'];

const EDUCATION_LEVELS = ['BAC', 'BAC_2', 'BAC_3', 'BAC_5', 'BAC_8'];

const isIsoDate = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text));

const isSalary = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= SALARY_MAX;

/**
 * Field rules of JobCreateRequest (API_CONTRACTS.md §2 and §7.1); a patch only checks the fields it carries,
 * except the salary order, checked against the saved offer (`current`) when only one bound is sent.
 */
function validateJob(request: Partial<JobCreateRequest>, partial: boolean, current?: Job) {
  const e: Record<string, string> = {};
  const { title, missions, profile, offer, requiredSkills, location } = request;
  const has = (k: keyof JobCreateRequest) => !partial || k in request;
  if (has('title')) {
    if (!title?.trim()) e.title = 'L’intitulé est obligatoire';
    else if (title.length > 255) e.title = '255 caractères maximum';
  }
  // BE-JOB-17: missions mandatory, profile and offer optional; their concatenation fits the 20 000 characters.
  if (has('missions')) {
    if (!missions || missions.trim().length < 20 || missions.length > 20000) {
      e.missions = 'Les missions doivent contenir entre 20 et 20 000 caractères';
    }
  }
  if (!e.missions && (has('missions') || 'profile' in request || 'offer' in request)) {
    const next = {
      missions: missions ?? current?.missions ?? '',
      profile: 'profile' in request ? profile : current?.profile,
      offer: 'offer' in request ? offer : current?.offer,
    };
    if (composeDescription(next.missions, next.profile, next.offer).length > 20000) {
      e.missions = 'L’offre complète (missions, profil, ce que nous offrons) ne doit pas dépasser 20 000 caractères';
    }
  }
  // BE-JOB-18: weight 1..5, optional minimum level 1..5, at least one mandatory skill.
  if (has('requiredSkills')) {
    const scale = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 5;
    if (!requiredSkills?.length || requiredSkills.length > 50) e.requiredSkills = 'Indiquez entre 1 et 50 compétences';
    else if (requiredSkills.some((s) => !s.name?.trim() || s.name.length > 100)) e.requiredSkills = '100 caractères maximum par compétence';
    else if (requiredSkills.some((s) => !scale(s.weight) || (s.minLevel != null && !scale(s.minLevel)))) {
      e.requiredSkills = 'Le poids et le niveau minimum vont de 1 à 5';
    } else if (!requiredSkills.some((s) => s.mandatory)) e.requiredSkills = 'Au moins une compétence doit être obligatoire';
  }
  if (has('location')) {
    if (!location?.trim()) e.location = 'Le lieu est obligatoire';
    else if (location.length > 255) e.location = '255 caractères maximum';
  }
  // EXT-JOB-01: work mode and positions may be omitted on creation (defaults) but never removed.
  if ('workMode' in request && !WORK_MODES.includes(String(request.workMode))) {
    e.workMode = 'Choisissez un mode de travail';
  }
  if ('positions' in request) {
    const n = request.positions;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 100) e.positions = 'Entre 1 et 100 postes';
  }
  if (request.salaryMin != null && !isSalary(request.salaryMin)) e.salaryMin = 'Un montant entier entre 0 et 1 000 000';
  if (request.salaryMax != null && !isSalary(request.salaryMax)) e.salaryMax = 'Un montant entier entre 0 et 1 000 000';
  const min = 'salaryMin' in request ? request.salaryMin : current?.salaryMin;
  const max = 'salaryMax' in request ? request.salaryMax : current?.salaryMax;
  if (!e.salaryMin && !e.salaryMax && min != null && max != null && min > max) {
    e.salaryMax = 'Le salaire maximum doit être supérieur ou égal au minimum';
  }
  if (request.applicationDeadline != null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(request.applicationDeadline)) e.applicationDeadline = 'Date invalide';
    else if (request.applicationDeadline < today()) e.applicationDeadline = 'La date limite doit être aujourd’hui ou plus tard';
  }
  // BE-JOB-20: up to 10 languages, each with a CEFR minimum level; known education level.
  const languages = request.requiredLanguages ?? [];
  if (languages.length > MAX_LANGUAGES) e.requiredLanguages = `${MAX_LANGUAGES} langues maximum`;
  else if (new Set(languages.map((l) => normalize(l.language ?? ''))).size < languages.length) {
    e.requiredLanguages = 'Chaque langue ne peut être demandée qu’une fois';
  }
  languages.forEach((l, i) => {
    if (!l.language?.trim() || l.language.length > 100) e[`requiredLanguages[${i}].language`] = 'La langue est obligatoire (100 caractères maximum)';
    if (!LANGUAGE_LEVELS.includes(l.minLevel)) e[`requiredLanguages[${i}].minLevel`] = 'Niveau inconnu : A1, A2, B1, B2, C1, C2 ou NATIVE';
  });
  if (request.minEducation != null && !EDUCATION_LEVELS.includes(request.minEducation)) e.minEducation = 'Niveau de formation inconnu';
  // BE-JOB-22: 0 to 6 steps, a name each, optional duration and stage.
  const steps = request.recruitmentSteps ?? [];
  if (steps.length > MAX_STEPS) e.recruitmentSteps = `${MAX_STEPS} étapes maximum`;
  steps.forEach((s, i) => {
    if (!s.name?.trim() || s.name.length > STEP_NAME_MAX) e[`recruitmentSteps[${i}].name`] = `Entre 1 et ${STEP_NAME_MAX} caractères`;
    if ((s.duration?.length ?? 0) > STEP_DURATION_MAX) e[`recruitmentSteps[${i}].duration`] = `${STEP_DURATION_MAX} caractères maximum`;
    if (s.stage && !RECRUITMENT_STAGES.includes(s.stage)) e[`recruitmentSteps[${i}].stage`] = 'Statut associé inconnu';
  });
  // BE-JOB-23: known category, 5 tags of 30 characters.
  if (request.category != null && !(request.category in CATEGORY_LABEL)) e.category = 'Catégorie inconnue';
  const tagsIssue = listIssue(cleanList(request.tags ?? []), MAX_TAGS, TAG_MAX);
  if (tagsIssue) e.tags = tagsIssue;
  const benefitsIssue = listIssue(cleanList(request.benefits ?? []), MAX_BENEFITS, BENEFIT_MAX);
  if (benefitsIssue) e.benefits = benefitsIssue;
  // BE-JOB-21: the duration is checked against the contract once the patch is merged.
  if (request.startDate != null && !isIsoDate(request.startDate)) e.startDate = 'Date invalide';
  const duration = 'durationMonths' in request ? request.durationMonths : current?.durationMonths;
  const contract = request.contractType ?? current?.contractType;
  if (duration != null) {
    if (!Number.isInteger(duration) || duration < 1 || duration > 60) e.durationMonths = 'La durée va de 1 à 60 mois';
    else if (contract && !FIXED_TERM_CONTRACTS.includes(contract)) {
      e.durationMonths = 'La durée ne s’applique qu’aux CDD, stages et alternances';
    }
  }
  // BE-JOB-09: 5 questions, at least 2 choices for a multiple choice.
  const questions = request.screeningQuestions ?? [];
  if (questions.length > MAX_QUESTIONS) e.screeningQuestions = `${MAX_QUESTIONS} questions de présélection au plus`;
  questions.forEach((q, i) => {
    const options = q.type === 'CHOICE' ? cleanList(q.options) : [];
    const answers = q.type === 'YES_NO' ? ['YES', 'NO'] : options;
    if (!q.text.trim() || q.text.trim().length > 300) e[`screeningQuestions[${i}].text`] = 'La question est obligatoire (300 caractères maximum)';
    else if (q.type === 'CHOICE' && options.length < 2) e[`screeningQuestions[${i}].options`] = 'Au moins 2 réponses';
    else if (options.length > 10 || options.some((o) => o.length > 150)) e[`screeningQuestions[${i}].options`] = '10 choix de 150 caractères au plus';
    else if (q.expectedAnswer?.trim() && !answers.includes(q.expectedAnswer.trim())) {
      e[`screeningQuestions[${i}].expectedAnswer`] = 'La réponse attendue doit être l’une des réponses proposées';
    }
  });
  if (request.publishAt && current) {
    if (current.status !== 'DRAFT') e.publishAt = 'Seul un brouillon peut être programmé';
    else if (request.publishAt !== current.publishAt && Date.parse(request.publishAt) <= Date.now()) {
      e.publishAt = 'La date de publication doit être dans le futur';
    }
  }
  const publishAt = 'publishAt' in request ? request.publishAt : current?.publishAt;
  const deadline = 'applicationDeadline' in request ? request.applicationDeadline : current?.applicationDeadline;
  if (publishAt && deadline && publishAt.slice(0, 10) > deadline) e.applicationDeadline = 'La clôture doit suivre la date de publication';
  if (Object.keys(e).length) throw new HttpError(400, 'Requête invalide', e);
}

const toQuestions = (questions: ScreeningQuestionRequest[] = []) =>
  questions.map((q) => ({ ...q, id: q.id ?? uuid(), text: q.text.trim(), options: q.type === 'CHOICE' ? cleanList(q.options) : [] }));

/** BE-JOB-15: must this recruiter wait for an owner before publishing? */
function needsApproval(accountId: string) {
  const company = recruiterCompany(accountId);
  return Boolean(company?.jobApprovalRequired) && !isOwner(company!, accountId);
}

/** BE-JOB-15: a member changing a scheduled offer, its cover or its test needs an owner again. */
export function scheduledOfferChanged(job: Job) {
  if (job.status === 'DRAFT' && job.publishAt && needsApproval(requireRole('RECRUITER').id)) Object.assign(job, { pendingApproval: true, approvalRefusal: null });
}

function ownersOnly() {
  const account = requireRole('RECRUITER');
  const company = recruiterCompany(account.id);
  if (!company || !isOwner(company, account.id)) throw new HttpError(403, 'Réservé aux propriétaires de l’entreprise.');
  return { account, company };
}

/** BE-COMP-13: the location of an offer attached to a site is the one of the site; 400 for another company's. */
function locationOfSite(companyId: string, siteId: string) {
  const site = db.companies.find((c) => c.id === companyId)?.sites?.find((s) => s.id === siteId);
  if (!site) throw new HttpError(400, 'Requête invalide', { siteId: 'Ce site n’existe pas dans votre entreprise' });
  return siteLocation(site);
}

/** BE-JOB-16: the contact of an offer is a member of the company. */
function assertContact(companyId: string, contactId?: string | null) {
  if (contactId && !db.companies.some((c) => c.id === companyId && c.members.includes(contactId))) {
    throw new HttpError(400, 'Requête invalide', { contactRecruiterId: 'Le référent doit être membre de votre entreprise' });
  }
}

/** Responses always carry the stage of a step (BE-JOB-22). */
const withStages = (steps: RecruitmentStepRequest[]) =>
  steps.map((s, i) => ({ name: s.name.trim(), duration: s.duration?.trim() || null, stage: s.stage ?? defaultStage(i, steps.length) }));

function dropCover(jobId: string) {
  coverBlobs.delete(jobId);
  delete db.covers[jobId];
}

/** The caller's own offer that can still be edited, as for a patch. */
function editableJob(jobId: string) {
  assertOwnsJob(requireRole('RECRUITER').id, jobId);
  const job = findJob(jobId);
  if (job.status === 'CLOSED' || job.status === 'MODERATED') {
    throw new HttpError(409, 'Une offre clôturée ou modérée ne peut plus être modifiée.');
  }
  return job;
}

const normalize = (s: string) => s.trim().toLowerCase();

/** EXT-JOB-01: keeps offers paying at least `minSalary` (by their maximum, else their minimum). */
const paysAtLeast = (job: Job, minSalary: number) =>
  job.salaryMax != null ? job.salaryMax >= minSalary : job.salaryMin != null && job.salaryMin >= minSalary;

/** BE-SUB-01 : 402 au-delà des offres en ligne de l'offre gratuite. */
function checkQuota(companyId: string) {
  if (quotaReached(companyId)) {
    throw new HttpError(402, `L’offre gratuite est limitée à ${FREE_ACTIVE_OFFERS} offres en ligne : clôturez-en une ou passez à l’offre Premium.`);
  }
}

/** Offers of a search, newest first (BE-JOB-04). */
function matchingJobs({ keyword, location, skills, contractType, experienceLevel, companyId, status, workMode, minSalary, category, tag, language, benefit }: JobSearchParams) {
  const account = viewer(); // a visitor reads published offers only (BE-JOB-25)
  const own = account?.role === 'RECRUITER' ? recruiterCompany(account.id) : undefined;
  const mine = companyId === 'me';
  if (mine && account?.role !== 'RECRUITER') throw new HttpError(account ? 403 : 401);
  // Candidates and the default view only see PUBLISHED offers; `me` and admins see every status.
  const seesAll = account?.role === 'ADMIN' || mine;
  const term = keyword?.trim().toLowerCase();
  const wanted = (skills ?? []).map(normalize).filter(Boolean);
  const salaryFloor = minSalary === '' || minSalary === undefined ? null : Number(minSalary);
  return db.jobs
    .filter((j) => {
      if (mine ? j.companyId !== own?.id : companyId && j.companyId !== companyId) return false;
      if (!seesAll && j.status !== 'PUBLISHED') return false;
      if (seesAll && status && j.status !== status) return false;
      if (contractType && j.contractType !== contractType) return false;
      if (experienceLevel && j.experienceLevel !== experienceLevel) return false;
      if (workMode && j.workMode !== workMode) return false;
      if (salaryFloor !== null && !paysAtLeast(j, salaryFloor)) return false;
      if (category && j.category !== category) return false;
      if (tag?.trim() && !j.tags?.some((t) => sameText(t, tag))) return false;
      if (language?.trim() && !j.requiredLanguages?.some((l) => sameText(l.language, language))) return false;
      if (benefit?.trim()) {
        const company = db.companies.find((c) => c.id === j.companyId);
        if (!offerBenefits(j, company).items.some((b) => sameText(b, benefit))) return false;
      }
      if (location && !j.location.toLowerCase().includes(location.toLowerCase())) return false;
      if (term && !`${j.title} ${j.description}`.toLowerCase().includes(term)) return false;
      if (wanted.length && !j.requiredSkills.some((s) => wanted.includes(normalize(s.name)))) return false;
      return true;
    })
    .sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
}

function countBy<T extends string>(jobs: Job[], value: (job: Job) => T): Facet<T>[] {
  const counts = new Map<T, number>();
  jobs.forEach((job) => counts.set(value(job), (counts.get(value(job)) ?? 0) + 1));
  return [...counts].map(([v, count]) => ({ value: v, count })).sort((x, y) => y.count - x.count || x.value.localeCompare(y.value)).slice(0, 10);
}

export const mockJobsApi: JobsApi = {
  async recommendations(limit = 10) {
    await delay();
    const account = requireRole('CANDIDATE');
    closeExpiredJobs();
    const profile = findProfile(account.id);
    if (!profile) return [];
    // AI-REC-05: offers against the candidate's preferences are left out, the others may be penalised.
    return db.jobs
      .filter((j) => j.status === 'PUBLISHED')
      .map((j) => ({ job: j, verdict: judgeOffer(profile.preferences, j) }))
      .filter(({ verdict }) => !verdict?.excluded)
      .map(({ job: j, verdict }) => ({
        jobId: j.id,
        title: j.title,
        companyId: j.companyId,
        companyName: summary(j.id).companyName,
        location: j.location,
        contractType: j.contractType,
        experienceLevel: j.experienceLevel,
        publishedAt: j.publishedAt,
        score: Math.round(computeMatch(profile, j).score * (verdict?.factor ?? 1) * 10) / 10,
        preferenceNotes: verdict?.notes ?? [],
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  },

  async search(params) {
    await delay();
    closeExpiredJobs();
    const { page = 0, size = 20, companyId } = params;
    const pageSize = Math.min(Math.max(size, 1), 50);
    const filtered = matchingJobs(params);
    return {
      content: filtered.slice(page * pageSize, (page + 1) * pageSize).map((j) => summary(j.id, companyId === 'me')),
      page,
      size: pageSize,
      totalElements: filtered.length,
      totalPages: Math.ceil(filtered.length / pageSize),
    };
  },

  async facets(params) {
    await delay();
    return {
      locations: countBy(matchingJobs({ ...params, location: '' }), (j) => j.location),
      contractTypes: countBy(matchingJobs({ ...params, contractType: '' }), (j) => j.contractType),
      experienceLevels: countBy(matchingJobs({ ...params, experienceLevel: '' }), (j) => j.experienceLevel),
    };
  },

  async uploadCover(jobId, file) {
    await delay();
    const job = editableJob(jobId);
    if (file.size > COVER_MAX_BYTES) throw new HttpError(413, 'L’image ne doit pas dépasser 2 Mo.');
    const issue = coverIssue(file);
    if (issue) throw new HttpError(400, issue);
    dropCover(jobId);
    coverBlobs.set(jobId, file);
    const dataUrl = await toDataUrl(file);
    if (dataUrl.length <= PERSISTED_IMAGE_MAX) db.covers[jobId] = dataUrl;
    job.coverUrl = `/api/v1/jobs/${jobId}/cover?v=${uuid()}`;
    job.updatedAt = now();
    scheduledOfferChanged(job);
    save();
    return clone(job);
  },

  async removeCover(jobId) {
    await delay();
    const job = editableJob(jobId);
    dropCover(jobId);
    if (job.coverUrl) scheduledOfferChanged(job);
    job.coverUrl = null;
    job.updatedAt = now();
    save();
  },

  async getCover({ id }) {
    await mockJobsApi.get(id); // same visibility as the offer
    const blob = coverBlobs.get(id);
    if (blob) return blob;
    const source = db.covers[id];
    if (!source) throw new HttpError(404, 'Cette offre n’a pas d’image de couverture.');
    if (!source.startsWith('data:')) return (await fetch(source)).blob();
    return dataUrlToBlob(source);
  },

  async get(jobId) {
    await delay(160);
    const account = viewer(); // a visitor reads published offers only (BE-JOB-08)
    closeExpiredJobs();
    const job = findJob(jobId);
    const owner = account?.role === 'RECRUITER' && recruiterCompany(account.id)?.id === job.companyId;
    if (job.status !== 'PUBLISHED' && account?.role !== 'ADMIN' && !owner) throw new HttpError(404, 'Offre introuvable.');
    return summary(jobId);
  },

  async create(request) {
    await delay();
    const account = requireRole('RECRUITER');
    requireVerifiedEmail(account);
    const company = recruiterCompany(account.id);
    if (!company) throw new HttpError(403, 'Créez d’abord votre entreprise.');
    if (request.siteId) request = { ...request, location: locationOfSite(company.id, request.siteId) };
    validateJob(request, false);
    assertContact(company.id, request.contactRecruiterId);
    const stamp = now();
    const scheduled = Boolean(request.publishAt && request.publishAt > stamp);
    const waiting = needsApproval(account.id);
    const online = !scheduled && !waiting;
    if (online) checkQuota(company.id);
    const job: Job = {
      title: request.title,
      description: composeDescription(request.missions, request.profile, request.offer),
      missions: request.missions,
      profile: request.profile?.trim() ? request.profile : null,
      offer: request.offer?.trim() ? request.offer : null,
      requiredSkills: request.requiredSkills.map((s) => ({ ...s, minLevel: s.minLevel ?? null })),
      experienceLevel: request.experienceLevel,
      contractType: request.contractType,
      location: request.location,
      siteId: request.siteId ?? null,
      workMode: request.workMode ?? 'ON_SITE',
      salaryMin: request.salaryMin ?? null,
      salaryMax: request.salaryMax ?? null,
      applicationDeadline: request.applicationDeadline ?? null,
      positions: request.positions ?? 1,
      requiredLanguages: request.requiredLanguages ?? [],
      minEducation: request.minEducation ?? null,
      startDate: request.startDate ?? null,
      durationMonths: request.durationMonths ?? null,
      recruitmentSteps: withStages(request.recruitmentSteps ?? []),
      category: request.category ?? null,
      tags: cleanList(request.tags ?? []),
      benefits: cleanList(request.benefits ?? []),
      anonymous: Boolean(request.anonymous),
      screeningQuestions: toQuestions(request.screeningQuestions),
      contactRecruiterId: request.contactRecruiterId ?? account.id,
      publishAt: scheduled ? request.publishAt : null,
      pendingApproval: waiting,
      approvalRefusal: null,
      coverUrl: null,
      id: uuid(),
      companyId: company.id,
      status: online ? 'PUBLISHED' : 'DRAFT',
      publishedAt: online ? stamp : null,
      updatedAt: stamp,
      moderationReason: null,
    };
    db.jobs.push(job);
    save();
    return clone(job);
  },

  async update(jobId, patch) {
    await delay();
    const job = editableJob(jobId);
    if (patch.siteId) patch = { ...patch, location: locationOfSite(job.companyId, patch.siteId) };
    else if (patch.location !== undefined && patch.location !== job.location) patch = { ...patch, siteId: null };
    validateJob(patch, true, job);
    assertContact(job.companyId, patch.contactRecruiterId);
    Object.assign(job, patch, { updatedAt: now() });
    if (patch.recruitmentSteps) job.recruitmentSteps = withStages(patch.recruitmentSteps);
    if (patch.screeningQuestions) job.screeningQuestions = toQuestions(patch.screeningQuestions);
    scheduledOfferChanged(job);
    if (patch.tags) job.tags = cleanList(patch.tags);
    if (patch.benefits) job.benefits = cleanList(patch.benefits);
    for (const key of ['profile', 'offer'] as const) if (!job[key]?.trim()) job[key] = null;
    job.description = composeDescription(job.missions, job.profile, job.offer);
    save();
    return clone(job);
  },

  async updateStatus(jobId, status) {
    await delay();
    const account = requireRole('RECRUITER');
    if (status === 'PUBLISHED') requireVerifiedEmail(account);
    assertOwnsJob(account.id, jobId);
    const job = findJob(jobId);
    if (job.status === 'MODERATED') throw new HttpError(403, 'Cette offre a été modérée par l’administration.');
    if (!JOB_STATUS_TRANSITIONS[job.status].includes(status)) {
      throw new HttpError(400, `Transition impossible : ${job.status} → ${status}.`);
    }
    if (status === 'PUBLISHED' && deadlinePassed(job.applicationDeadline)) {
      throw new HttpError(
        409,
        job.status === 'CLOSED'
          ? 'La date limite de candidature est dépassée : dupliquez l’offre pour la republier.'
          : 'La date limite de candidature est dépassée : modifiez-la ou supprimez-la avant de publier.',
      );
    }
    if (job.status === 'DRAFT' && needsApproval(account.id)) {
      Object.assign(job, { pendingApproval: true, approvalRefusal: null, updatedAt: now() });
      save();
      return clone(job);
    }
    if (status === 'PUBLISHED') checkQuota(job.companyId);
    job.status = status;
    Object.assign(job, { publishAt: null, pendingApproval: false, approvalRefusal: null });
    job.updatedAt = now();
    if (status === 'PUBLISHED' && !job.publishedAt) job.publishedAt = job.updatedAt;
    save();
    return clone(job);
  },

  async duplicate(jobId) {
    await delay();
    const account = requireRole('RECRUITER');
    assertOwnsJob(account.id, jobId);
    const source = findJob(jobId);
    if (source.status === 'MODERATED') throw new HttpError(409, 'Une offre retirée par modération ne peut pas être dupliquée.');
    const copy: Job = {
      ...clone(source),
      id: uuid(),
      title: `${source.title.slice(0, 247)} (copie)`,
      status: 'DRAFT',
      publishedAt: null,
      updatedAt: now(),
      applicationDeadline: null,
      moderationReason: null,
      publishAt: null,
      pendingApproval: false,
      approvalRefusal: null,
    };
    // Like job-service, the copy keeps the cover.
    if (source.coverUrl) {
      copy.coverUrl = `/api/v1/jobs/${copy.id}/cover?v=${uuid()}`;
      const blob = coverBlobs.get(jobId);
      if (blob) coverBlobs.set(copy.id, blob);
      if (db.covers[jobId]) db.covers[copy.id] = db.covers[jobId];
    }
    db.jobs.push(copy);
    save();
    return clone(copy);
  },

  async pendingApproval() {
    await delay();
    const { company } = ownersOnly();
    return clone(db.jobs.filter((j) => j.companyId === company.id && j.pendingApproval));
  },

  async decideApproval(jobId, approved, reason) {
    await delay();
    const { account } = ownersOnly();
    if (approved) requireVerifiedEmail(account);
    assertOwnsJob(account.id, jobId);
    const job = findJob(jobId);
    if (!job.pendingApproval) throw new HttpError(409, 'Cette offre n’attend pas de validation.');
    if (!approved && !reason?.trim()) throw new HttpError(400, 'Un refus doit être motivé');
    if ((reason?.length ?? 0) > 500) throw new HttpError(400, 'Requête invalide', { reason: '500 caractères maximum' });
    if (approved && deadlinePassed(job.applicationDeadline)) {
      throw new HttpError(409, 'La date limite de candidature est dépassée : modifiez-la avant de valider.');
    }
    const stamp = now();
    if (approved && (!job.publishAt || job.publishAt <= stamp)) checkQuota(job.companyId);
    Object.assign(job, { pendingApproval: false, approvalRefusal: approved ? null : reason!.trim(), updatedAt: stamp });
    if (!approved) job.publishAt = null;
    else if (!job.publishAt || job.publishAt <= stamp) Object.assign(job, { status: 'PUBLISHED', publishAt: null, publishedAt: job.publishedAt ?? stamp });
    save();
    return clone(job);
  },

  async remove(jobId) {
    await delay();
    const account = requireRole('RECRUITER');
    assertOwnsJob(account.id, jobId);
    if (findJob(jobId).status !== 'DRAFT') {
      throw new HttpError(409, 'Seule une offre en brouillon peut être supprimée : clôturez plutôt une offre publiée.');
    }
    db.jobs = db.jobs.filter((j) => j.id !== jobId);
    delete db.tests[jobId];
    dropCover(jobId);
    save();
  },

  async save(jobId) {
    await delay(120);
    const account = requireRole('CANDIDATE');
    closeExpiredJobs();
    const job = db.jobs.find((j) => j.id === jobId);
    if (!job || job.status !== 'PUBLISHED') throw new HttpError(404, 'Offre introuvable.');
    const mine = db.savedJobs.filter((s) => s.candidateId === account.id);
    if (mine.some((s) => s.jobId === jobId)) return;
    if (mine.length >= MAX_SAVED_JOBS) {
      throw new HttpError(409, `Vous avez déjà ${MAX_SAVED_JOBS} offres en favori : retirez-en avant d’en ajouter.`);
    }
    db.savedJobs.push({ candidateId: account.id, jobId, savedAt: now() });
    save();
  },

  async unsave(jobId) {
    await delay(120);
    const account = requireRole('CANDIDATE');
    db.savedJobs = db.savedJobs.filter((s) => !(s.candidateId === account.id && s.jobId === jobId));
    save();
  },

  async saved() {
    await delay();
    const account = requireRole('CANDIDATE');
    closeExpiredJobs();
    return db.savedJobs
      .filter((s) => s.candidateId === account.id)
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
      .flatMap((s) => {
        const job = db.jobs.find((j) => j.id === s.jobId);
        return job && (job.status === 'PUBLISHED' || job.status === 'CLOSED') ? [summary(job.id)] : [];
      });
  },
};
