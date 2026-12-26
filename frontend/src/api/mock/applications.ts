import { sourceOf } from '../../lib/applicationSource';
import { HttpError } from '../../lib/errors';
import { toCsv } from '../../lib/csv';
import { APPLICATION_STATUS, formatScore } from '../../lib/format';
import { buildInterviewIcs } from '../../lib/ics';
import { EVALUATION_CRITERIA, isEvaluable, OPINION_MAX, summarizeEvaluations } from '../../lib/evaluation';
import { fillTemplate } from '../../lib/messageTemplate';
import { BULK_MAX } from '../../lib/pipeline';
import { interviewState, STATUS_MESSAGE_MAX, validateInterview, validateProposal } from '../../lib/interview';
import {
  APPLICATION_STATUS_TRANSITIONS,
  type Account,
  type Application,
  type ApplicationNote,
  type ApplicationStatus,
  type Interview,
  type InterviewRequest,
  type PipelineTrigger,
  type UpcomingInterview,
} from '../../types';
import type { ApplicationsApi, BulkMoveResult, NoteRequest, ScreeningReply, StatusChangeOptions } from '../applications';
import { pipelineOf, stageOf } from './pipelines';
import { generateInterviewQuestions } from './interviewQuestions';
import { inviteAutomatically } from './firstInterviews';
import { computeMatch, missingSkills } from './scoring';
import {
  assertOwnsJob,
  audit,
  clone,
  closeExpiredJobs,
  currentAccount,
  db,
  deadlinePassed,
  delay,
  findJob,
  findProfile,
  now,
  recruiterCompany,
  requireRole,
  identityHidden,
  requireVerifiedEmail,
  save,
  uuid,
} from './store';

/** The AI scores an application in the background: the application exists first, its score follows. */
const SCORE_DELAY_MS = 1500;
const COVER_LETTER_MAX = 5000;
const NOTE_MAX = 2000;
const UPCOMING_MAX = 50;

const WITHDRAWABLE = ['RECEIVED', 'IN_REVIEW'];

export function findApplication(id: string) {
  const application = db.applications.find((a) => a.id === id);
  if (!application) throw new HttpError(404, 'Candidature introuvable.');
  return application;
}

/** Recruiter view (EXT-APP-03): the team's notes count and average rating, one decimal. */
function forRecruiter(application: Application): Application {
  const notes = db.notes.filter((n) => n.applicationId === application.id);
  const rated = notes.flatMap((n) => (n.rating ? [n.rating] : []));
  return {
    ...clone(application),
    notesCount: notes.length,
    averageRating: rated.length ? Math.round((rated.reduce((a, b) => a + b, 0) / rated.length) * 10) / 10 : null,
    // BE-APP-09: a cover letter is usually signed.
    ...(identityHidden(application) ? { anonymous: true, coverLetter: null } : { anonymous: false }),
  };
}

/** Candidate view: the team's notes never leave the recruiters. */
const forCandidate = (application: Application): Application => ({
  ...clone(application),
  notesCount: null,
  averageRating: null,
  screeningAnswers: application.screeningAnswers?.map((a) => ({ ...a, matches: null })),
  outOfCriteria: null,
  referredBy: null,
  // The stages are internal: neither their names nor the silent moves between them reach the candidate.
  stageId: null,
  pastInterviews: application.pastInterviews?.map((p) => ({ ...p, stageName: null })),
  statusHistory: application.statusHistory
    .filter((h, i, all) => h.message || h.status !== all[i - 1]?.status)
    .map((h) => ({ ...clone(h), stageName: null })),
});

function toInterview(request: InterviewRequest): Interview {
  const errors = validateInterview(request);
  if (Object.keys(errors).length) {
    throw new HttpError(400, 'Requête invalide', Object.fromEntries(Object.entries(errors).map(([k, v]) => [`interview.${k}`, v])));
  }
  return {
    scheduledAt: new Date(request.scheduledAt).toISOString(),
    durationMinutes: request.durationMinutes ?? 60,
    mode: request.mode,
    type: request.type ?? null,
    location: request.location?.trim() || null,
    status: 'CONFIRMED',
    slots: null,
    proposedBy: null,
  };
}

/** BE-COMP-09: the recruiter's signature ends their message, when there is one and it fits. */
function signed(recruiterId: string, message: string | null) {
  const signature = db.recruiterSettings[recruiterId]?.signature;
  if (!message || !signature || message.endsWith(signature)) return message;
  const text = `${message}\n\n${signature}`;
  return text.length > STATUS_MESSAGE_MAX ? message : text;
}

function checkNote({ content, rating }: NoteRequest) {
  const errors: Record<string, string> = {};
  if (!content?.trim() || content.length > NOTE_MAX) errors.content = `La note doit contenir entre 1 et ${NOTE_MAX} caractères`;
  if (rating != null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) errors.rating = 'Une note entre 1 et 5';
  if (Object.keys(errors).length) throw new HttpError(400, 'Requête invalide', errors);
}

/** A recruiter of the owning company may read and write; an admin may only read. */
function canReadNotes(applicationId: string) {
  const account = requireRole('RECRUITER', 'ADMIN');
  const application = findApplication(applicationId);
  if (account.role === 'RECRUITER') assertOwnsJob(account.id, application.jobId);
  return { account, application };
}

interface Move extends Omit<StatusChangeOptions, 'message'> {
  /** null for a rule of the pipeline. */
  actorId: string | null;
  status: ApplicationStatus;
  message: string | null;
}

/** BE-APP-04, BE-PIPE-02 — same rules as ApplicationService.move. */
function move(application: Application, { actorId, status, stageId, message, interview: request, rejectionReason }: Move) {
  const pipeline = pipelineOf(application.jobId);
  const from = stageOf(pipeline, application);
  const stage = stageId ? pipeline.stages.find((s) => s.id === stageId) : pipeline.stages.find((s) => s.phase === status);
  if (stageId && !stage) throw new HttpError(400, 'Cette étape ne fait pas partie du pipeline de l’offre');
  if (stageId && stage!.phase !== status) throw new HttpError(400, `L’étape « ${stage!.name} » ne correspond pas au statut ${status}`);
  const betweenStages = Boolean(stageId) && status === application.status;
  if (betweenStages && stage!.id === from?.id) throw new HttpError(409, `La candidature est déjà à l’étape « ${stage!.name} »`);
  // Withdrawing is reserved to the candidate; every other move follows ALLOWED_TRANSITIONS.
  if (status === 'WITHDRAWN' || (!betweenStages && !APPLICATION_STATUS_TRANSITIONS[application.status].includes(status))) {
    throw new HttpError(400, `Transition impossible : ${application.status} → ${status}.`);
  }
  if (request && status !== 'INTERVIEW') throw new HttpError(400, 'Un entretien ne peut être fourni qu’avec le statut INTERVIEW.');
  if (rejectionReason && status !== 'REJECTED') throw new HttpError(400, 'Un motif de refus ne peut être fourni qu’avec le statut REJECTED.');
  if (message && message.length > STATUS_MESSAGE_MAX) {
    throw new HttpError(400, 'Requête invalide', { message: `${STATUS_MESSAGE_MAX} caractères maximum` });
  }
  const interview = request ? toInterview(request) : null;
  if (betweenStages && status === 'INTERVIEW') closeRound(application, from?.name ?? null);
  const wasHidden = identityHidden(application);
  const profile = findProfile(application.candidateId);
  application.status = status;
  application.stageId = stage?.id ?? null;
  application.statusHistory.push({
    status,
    changedAt: now(),
    changedBy: actorId,
    message,
    stageName: stage?.name ?? null,
    ...(rejectionReason ? { rejectionReason } : {}),
    ...(rejectionReason === 'SKILLS' && profile ? { missingSkills: missingSkills(profile, findJob(application.jobId)) } : {}),
  });
  const actor = actorId ?? application.candidateId;
  if (wasHidden && !identityHidden(application)) audit('IDENTITY_REVEALED', 'Application', application.id, actor);
  if (interview) application.interview = interview;
  const action = actorId === null ? 'APPLICATION_MOVED_BY_RULE' : betweenStages ? 'APPLICATION_STAGE_CHANGED' : 'APPLICATION_STATUS_CHANGED';
  audit(action, 'Application', application.id, actor);
  if (interview) audit('INTERVIEW_SCHEDULED', 'Application', application.id, actor);
}

/** BE-PIPE-03 — an interview that took place goes to the past ones; one still ahead must be cancelled first. */
function closeRound(application: Application, stageName: string | null) {
  const { interview } = application;
  if (!interview) return;
  if (interviewState(interview) !== 'CANCELLED') {
    if (interviewState(interview) !== 'CONFIRMED' || !interview.scheduledAt || Date.parse(interview.scheduledAt) > Date.now()) {
      throw new HttpError(409, 'Un entretien est encore prévu à cette étape : annulez-le ou attendez qu’il ait lieu');
    }
    const { scheduledAt, durationMinutes, mode, type } = interview;
    const round = application.interviewRound ?? 1;
    application.pastInterviews = [
      ...(application.pastInterviews ?? []),
      { round, stageName, scheduledAt, durationMinutes, mode, type: type ?? null },
    ];
    application.interviewRound = round + 1;
  }
  application.interview = null;
}

function personalized(message: string | null, application: Application) {
  if (!message) return null;
  const prenom = identityHidden(application) ? null : findProfile(application.candidateId)?.firstName;
  return fillTemplate(message, { prenom, offre: findJob(application.jobId).title });
}

/** BE-PIPE-04 — only ever forward, and never out of a decision; a rule that cannot apply changes nothing. */
export function applyRule(application: Application, trigger: PipelineTrigger) {
  const pipeline = pipelineOf(application.jobId);
  const rule = pipeline.rules.find((r) => r.trigger === trigger);
  const target = pipeline.stages.find((s) => s.id === rule?.targetStageId);
  const from = stageOf(pipeline, application);
  if (!rule || !target || (application.status !== 'RECEIVED' && !from)) return;
  if (from && pipeline.stages.indexOf(target) <= pipeline.stages.indexOf(from)) return;
  try {
    move(application, { actorId: null, status: target.phase, stageId: target.id, message: personalized(rule.message, application) });
  } catch {
    // As in application-service: the recruiter moves the application by hand.
  }
}

/** Criteria of the stage the application is in, else the default ones (BE-PIPE-03). */
function gridOf(application: Application) {
  const own = stageOf(pipelineOf(application.jobId), application)?.criteria ?? [];
  return own.length ? own.map((label) => ({ key: label, label })) : EVALUATION_CRITERIA;
}

/** BE-APP-01: the checks of an application, in the contract order. */
function checkApplication(account: Account, jobId: string, coverLetter: string | undefined, answers: ScreeningReply[]) {
  closeExpiredJobs();
  const job = findJob(jobId);
  if (job.status !== 'PUBLISHED') throw new HttpError(409, 'Cette offre n’accepte plus de candidatures.');
  if (deadlinePassed(job.applicationDeadline)) throw new HttpError(409, 'La date limite de candidature est dépassée.');
  const profile = findProfile(account.id);
  if (!profile || !profile.cvUrl) {
    throw new HttpError(422, 'Complétez votre profil et déposez votre CV avant de postuler.');
  }
  if (db.applications.some((a) => a.jobId === jobId && a.candidateId === account.id && a.status !== 'WITHDRAWN')) {
    throw new HttpError(409, 'Vous avez déjà postulé à cette offre.');
  }
  const letter = coverLetter?.trim() || null;
  if (letter && letter.length > COVER_LETTER_MAX) {
    throw new HttpError(400, 'Requête invalide', { coverLetter: `${COVER_LETTER_MAX} caractères maximum` });
  }
  // BE-JOB-09: same checks as application-service.
  const screeningAnswers = (job.screeningQuestions ?? []).map((q) => {
    const answer = answers.find((a) => a.questionId === q.id)?.answer.trim() || null;
    if (!answer && q.required) throw new HttpError(400, `Réponse obligatoire : ${q.text}`);
    const choices = q.type === 'YES_NO' ? ['YES', 'NO'] : q.options;
    if (answer && q.type !== 'TEXT' && !choices.includes(answer)) throw new HttpError(400, `Réponse non proposée : ${q.text}`);
    return { questionId: q.id, question: q.text, answer, matches: q.expectedAnswer ? q.expectedAnswer === answer : null };
  });
  return { job, profile, letter, screeningAnswers };
}

function send(account: Account, jobId: string, coverLetter?: string, answers: ScreeningReply[] = []) {
  const { job, profile, letter, screeningAnswers } = checkApplication(account, jobId, coverLetter, answers);
  const referral = db.referrals.find((r) => r.jobId === jobId && r.email === account.email.toLowerCase());
  const stamp = now();
  const application: Application = {
    id: uuid(),
    jobId,
    candidateId: account.id,
    status: 'RECEIVED',
    matchScore: null,
    appliedAt: stamp,
    statusHistory: [{ status: 'RECEIVED', changedAt: stamp, changedBy: account.id, message: null }],
    coverLetter: letter,
    interview: null,
    notesCount: null,
    averageRating: null,
    anonymous: Boolean(job.anonymous),
    screeningAnswers,
    outOfCriteria: screeningAnswers.some((a) => a.matches === false),
    referredBy: referral?.referrerId ?? null,
    source: referral ? 'REFERRAL' : (sourceOf(jobId) ?? 'PLATFORM'),
  };
  db.applications.push(application);
  if (screeningAnswers.some((a) => a.matches !== null) && !application.outOfCriteria) applyRule(application, 'SCREENING_PASSED');
  inviteAutomatically(application);
  save();
  setTimeout(() => {
    const stored = db.applications.find((a) => a.id === application.id);
    if (stored && !stored.matchScore) {
      stored.matchScore = computeMatch(profile, job);
      save();
    }
  }, SCORE_DELAY_MS);
  return forCandidate(application);
}

/** BE-APP-11: what waited for the email to be verified; an application refused in the meantime is dropped. */
function sendPending(account: Account) {
  const waiting = db.pendingApplications.filter((p) => p.candidateId === account.id);
  if (!waiting.length) return;
  db.pendingApplications = db.pendingApplications.filter((p) => p.candidateId !== account.id);
  for (const { jobId, coverLetter, answers } of waiting) {
    try {
      send(account, jobId, coverLetter, answers);
    } catch {
      // The real service tells the candidate with a notification.
    }
  }
  save();
}

export const mockApplicationsApi: ApplicationsApi = {
  async apply(jobId, coverLetter, answers) {
    await delay(500);
    const account = requireRole('CANDIDATE');
    requireVerifiedEmail(account);
    return send(account, jobId, coverLetter, answers);
  },

  async applyPending(jobId, coverLetter, answers) {
    await delay();
    const account = requireRole('CANDIDATE');
    if (account.emailVerified !== false) throw new HttpError(409, 'Votre adresse e-mail est vérifiée : postulez directement.');
    checkApplication(account, jobId, coverLetter, answers ?? []);
    const createdAt = now();
    db.pendingApplications = db.pendingApplications.filter((p) => p.candidateId !== account.id || p.jobId !== jobId);
    db.pendingApplications.push({ jobId, candidateId: account.id, coverLetter, answers, createdAt });
    save();
    return { jobId, createdAt };
  },

  async pending() {
    await delay();
    const account = requireRole('CANDIDATE');
    return db.pendingApplications.filter((p) => p.candidateId === account.id).map(({ jobId, createdAt }) => ({ jobId, createdAt }));
  },

  async exportCsv(jobId) {
    const applications = await this.forJob(jobId);
    audit('APPLICATIONS_EXPORTED', 'Job', jobId, currentAccount().id);
    save();
    const rows = applications.map((a, i) => {
      const profile = findProfile(a.candidateId);
      const name = a.anonymous ? `Candidat n°${i + 1}` : profile ? `${profile.firstName} ${profile.lastName}` : 'Compte supprimé';
      return [name, APPLICATION_STATUS[a.status].label, a.matchScore ? formatScore(a.matchScore.score) : '', a.appliedAt.slice(0, 10), stageOf(pipelineOf(jobId), a)?.name ?? ''];
    });
    return new Blob([toCsv([['Nom', 'Statut', 'Score', 'Date de candidature', 'Étape'], ...rows])], { type: 'text/csv;charset=utf-8' });
  },

  async coverLetter(candidateId, jobId) {
    await delay(900);
    if (requireRole('CANDIDATE').id !== candidateId) throw new HttpError(403);
    const job = findJob(jobId);
    const profile = findProfile(candidateId);
    if (!profile?.cvUrl) throw new HttpError(422, 'Ajoutez votre CV pour générer une lettre.');
    const missing = missingSkills(profile, job);
    const matchedSkills = job.requiredSkills.map((s) => s.name).filter((name) => !missing.includes(name)).slice(0, 5);
    const letter = [
      'Madame, Monsieur,',
      `Je vous adresse ma candidature au poste de ${job.title}.`,
      ...(matchedSkills.length
        ? [`Votre offre demande ${matchedSkills.join(', ')} : ces compétences figurent dans mon parcours et je souhaite les mettre au service de votre équipe.`]
        : []),
      'Un entretien me permettrait de vous présenter mon parcours et ma motivation.',
      'Je vous prie d’agréer, Madame, Monsieur, mes salutations distinguées.',
    ].join('\n\n');
    return { letter, matchedSkills, engine: 'rules' };
  },

  async refer(jobId, email, message) {
    await delay();
    const account = requireRole('RECRUITER');
    assertOwnsJob(account.id, jobId);
    if (findJob(jobId).status !== 'PUBLISHED') throw new HttpError(409, 'Seule une offre publiée accepte une cooptation.');
    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new HttpError(400, 'Requête invalide', { email: 'L’e-mail n’est pas valide' });
    if (message && message.length > 1000) throw new HttpError(400, 'Requête invalide', { message: '1000 caractères maximum' });
    if (db.referrals.some((r) => r.jobId === jobId && r.email === address)) {
      throw new HttpError(409, 'Cette personne a déjà été cooptée pour cette offre.');
    }
    const referral = { id: uuid(), jobId, email: address, referrerId: account.id, createdAt: now() };
    db.referrals.push(referral);
    save();
    return clone(referral);
  },

  async suggestSlots(applicationId, durationMinutes = 60) {
    await delay();
    const account = requireRole('RECRUITER');
    const application = findApplication(applicationId);
    assertOwnsJob(account.id, application.jobId);
    if (application.status !== 'INTERVIEW') throw new HttpError(409, 'La candidature doit être au stade « Entretien » pour proposer des créneaux.');
    if (durationMinutes < 15 || durationMinutes > 480) throw new HttpError(400, 'Un entretien dure de 15 à 480 minutes.');
    const companyId = findJob(application.jobId).companyId;
    const week = db.recruiterSettings[account.id]?.availability ?? [];
    // The interviews of the company that this recruiter planned, or that have no known organiser.
    const busy = db.applications.flatMap((a) =>
      a.interview?.scheduledAt &&
      interviewState(a.interview) === 'CONFIRMED' &&
      (a.interview.proposedBy ?? account.id) === account.id &&
      findJob(a.jobId).companyId === companyId
        ? [[Date.parse(a.interview.scheduledAt), Date.parse(a.interview.scheduledAt) + a.interview.durationMinutes * 60_000]]
        : [],
    );
    const found: string[] = [];
    for (let day = 1; day <= 21; day++) {
      const date = new Date(Date.now() + day * 86400000);
      for (const slot of week.filter((s) => s.day === (date.getDay() || 7))) {
        const at = (time: string) => new Date(date).setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0);
        const end = at(slot.end);
        const length = durationMinutes * 60_000;
        for (let start = at(slot.start); start + length <= end && found.length < 10; start += length) {
          if (!busy.some(([from, to]) => from < start + length && to > start)) found.push(new Date(start).toISOString());
        }
      }
    }
    return found;
  },

  async mine() {
    await delay();
    const account = requireRole('CANDIDATE');
    if (account.emailVerified !== false) sendPending(account);
    return db.applications
      .filter((a) => a.candidateId === account.id)
      .sort((a, b) => b.appliedAt.localeCompare(a.appliedAt))
      .map(forCandidate);
  },

  async forJob(jobId) {
    await delay();
    const account = requireRole('RECRUITER', 'ADMIN');
    if (account.role === 'RECRUITER') assertOwnsJob(account.id, jobId);
    findJob(jobId);
    return db.applications
      .filter((a) => a.jobId === jobId && a.status !== 'WITHDRAWN')
      .sort((a, b) => (b.matchScore?.score ?? -1) - (a.matchScore?.score ?? -1))
      .map(forRecruiter);
  },

  async updateStatus(applicationId, status, options = {}) {
    await delay();
    const account = requireRole('RECRUITER');
    const application = findApplication(applicationId);
    assertOwnsJob(account.id, application.jobId);
    move(application, { ...options, actorId: account.id, status, message: signed(account.id, options.message?.trim() || null) });
    save();
    return forRecruiter(application);
  },

  async bulkMove({ applicationIds, message, ...target }) {
    await delay();
    const account = requireRole('RECRUITER');
    if (!applicationIds.length || applicationIds.length > BULK_MAX) throw new HttpError(400, `De 1 à ${BULK_MAX} candidatures à la fois`);
    const result: BulkMoveResult = { updated: [], failed: [] };
    for (const id of new Set(applicationIds)) {
      try {
        const application = findApplication(id);
        assertOwnsJob(account.id, application.jobId);
        const text = signed(account.id, message?.trim() || null);
        move(application, { ...target, actorId: account.id, message: personalized(text, application) });
        result.updated.push(forRecruiter(application));
      } catch (err) {
        result.failed.push({ applicationId: id, error: (err as Error).message });
      }
    }
    save();
    return result;
  },

  async scheduleInterview(applicationId, request) {
    await delay();
    const account = requireRole('RECRUITER');
    const application = findApplication(applicationId);
    assertOwnsJob(account.id, application.jobId);
    if (application.status !== 'INTERVIEW') {
      throw new HttpError(409, 'Un entretien ne se planifie que pour une candidature au stade « Entretien ».');
    }
    application.interview = toInterview(request);
    audit('INTERVIEW_SCHEDULED', 'Application', application.id, account.id);
    save();
    return forRecruiter(application);
  },

  async upcomingInterviews() {
    await delay();
    const account = requireRole('RECRUITER');
    const company = recruiterCompany(account.id);
    if (!company) return [];
    const jobIds = new Set(db.jobs.filter((j) => j.companyId === company.id).map((j) => j.id));
    const from = Date.now();
    return db.applications
      .filter((a) => jobIds.has(a.jobId) && a.status === 'INTERVIEW' && a.interview?.scheduledAt && new Date(a.interview.scheduledAt).getTime() >= from)
      .sort((a, b) => a.interview!.scheduledAt!.localeCompare(b.interview!.scheduledAt!))
      .slice(0, UPCOMING_MAX)
      .map<UpcomingInterview>((a) => {
        const { scheduledAt, durationMinutes, mode, type, location } = a.interview!;
        return { applicationId: a.id, jobId: a.jobId, candidateId: a.candidateId, scheduledAt: scheduledAt!, durationMinutes, mode, type, location };
      });
  },

  // BE-INT-01 / BE-INT-02 — same rules as application-service (API_CONTRACTS.md §7.3).
  async proposeInterview(applicationId, proposal) {
    await delay();
    const account = requireRole('RECRUITER');
    const application = findApplication(applicationId);
    assertOwnsJob(account.id, application.jobId);
    if (application.status !== 'INTERVIEW') {
      throw new HttpError(409, 'La candidature doit être au stade « Entretien » pour proposer des créneaux.');
    }
    const errors = validateProposal(proposal);
    if (Object.keys(errors).length) throw new HttpError(400, 'Requête invalide', errors);
    application.interview = {
      scheduledAt: null,
      durationMinutes: proposal.durationMinutes ?? 60,
      mode: proposal.mode,
      type: proposal.type ?? null,
      location: proposal.location?.trim() || null,
      status: 'PROPOSED',
      slots: [...proposal.slots]
        .map((at) => new Date(at).toISOString())
        .sort()
        .map((startsAt) => ({ id: uuid(), startsAt })),
      proposedBy: account.id,
    };
    audit('INTERVIEW_SCHEDULED', 'Application', application.id, account.id);
    save();
    return forRecruiter(application);
  },

  async cancelInterview(applicationId) {
    await delay();
    const account = requireRole('RECRUITER');
    const application = findApplication(applicationId);
    assertOwnsJob(account.id, application.jobId);
    if (!application.interview || interviewState(application.interview) === 'CANCELLED') {
      throw new HttpError(409, 'Aucun entretien à annuler.');
    }
    application.interview.status = 'CANCELLED';
    application.interview.scheduledAt = null;
    save();
    return forRecruiter(application);
  },

  async confirmInterview(applicationId, slotId) {
    await delay();
    const account = requireRole('CANDIDATE');
    const application = findApplication(applicationId);
    if (application.candidateId !== account.id) throw new HttpError(403, 'Cette candidature ne vous appartient pas.');
    const interview = application.interview;
    if (interview?.status === 'CONFIRMED') throw new HttpError(409, 'L’entretien est déjà confirmé.');
    if (!interview || interview.status !== 'PROPOSED' || application.status !== 'INTERVIEW') {
      throw new HttpError(409, 'Aucun créneau d’entretien à confirmer.');
    }
    const slot = interview.slots?.find((s) => s.id === slotId);
    if (!slot) throw new HttpError(409, 'Ce créneau ne fait pas partie de la proposition.');
    if (new Date(slot.startsAt).getTime() <= Date.now()) throw new HttpError(409, 'Ce créneau est déjà passé.');
    interview.status = 'CONFIRMED';
    interview.scheduledAt = slot.startsAt;
    audit('INTERVIEW_CONFIRMED', 'Application', application.id, account.id);
    save();
    return forCandidate(application);
  },

  async interviewCalendar(applicationId) {
    await delay(150);
    const account = requireRole('CANDIDATE', 'RECRUITER');
    const application = findApplication(applicationId);
    if (account.role === 'CANDIDATE' && application.candidateId !== account.id) throw new HttpError(403);
    if (account.role === 'RECRUITER') assertOwnsJob(account.id, application.jobId);
    const interview = application.interview;
    if (!interview?.scheduledAt || interviewState(interview) !== 'CONFIRMED') {
      throw new HttpError(409, 'Aucun entretien confirmé pour cette candidature.');
    }
    const jobTitle = db.jobs.find((j) => j.id === application.jobId)?.title ?? null;
    const ics = buildInterviewIcs({
      applicationId: application.id,
      startsAt: interview.scheduledAt,
      durationMinutes: interview.durationMinutes,
      mode: interview.mode,
      location: interview.location,
      jobTitle,
    });
    return new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  },

  async notes(applicationId) {
    await delay(180);
    canReadNotes(applicationId);
    return clone(db.notes.filter((n) => n.applicationId === applicationId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  },

  async addNote(applicationId, { content, rating }) {
    await delay();
    const { account } = canReadNotes(applicationId);
    if (account.role !== 'RECRUITER') throw new HttpError(403);
    checkNote({ content, rating });
    const note: ApplicationNote = {
      id: uuid(),
      applicationId,
      authorId: account.id,
      content: content.trim(),
      rating: rating ?? null,
      createdAt: now(),
    };
    db.notes.push(note);
    save();
    return clone(note);
  },

  async updateNote(applicationId, noteId, { content, rating }) {
    await delay();
    const account = requireRole('RECRUITER');
    const note = db.notes.find((n) => n.id === noteId && n.applicationId === applicationId);
    if (!note) throw new HttpError(404, 'Note introuvable.');
    if (note.authorId !== account.id) throw new HttpError(403, 'Seul l’auteur d’une note peut la modifier.');
    checkNote({ content, rating });
    note.content = content.trim();
    note.rating = rating ?? null;
    save();
    return clone(note);
  },

  async deleteNote(applicationId, noteId) {
    await delay();
    const account = requireRole('RECRUITER');
    const application = findApplication(applicationId);
    assertOwnsJob(account.id, application.jobId);
    const note = db.notes.find((n) => n.id === noteId && n.applicationId === applicationId);
    if (!note) throw new HttpError(404, 'Note introuvable.');
    if (note.authorId !== account.id) throw new HttpError(403, 'Seul l’auteur d’une note peut la supprimer.');
    db.notes = db.notes.filter((n) => n.id !== noteId);
    save();
  },

  async withdraw(applicationId) {
    await delay();
    const account = requireRole('CANDIDATE');
    const application = findApplication(applicationId);
    if (application.candidateId !== account.id) throw new HttpError(403);
    if (!WITHDRAWABLE.includes(application.status)) {
      throw new HttpError(409, 'Cette candidature ne peut plus être retirée.');
    }
    application.status = 'WITHDRAWN';
    application.statusHistory.push({ status: 'WITHDRAWN', changedAt: now(), changedBy: account.id, message: null });
    save();
  },

  async matchPreview(jobId) {
    await delay(400);
    const account = requireRole('CANDIDATE');
    const job = findJob(jobId);
    const profile = findProfile(account.id);
    if (profile?.cvAnalysisStatus !== 'DONE') {
      throw new HttpError(422, 'Votre CV doit être analysé pour calculer un score.');
    }
    return computeMatch(profile, job);
  },

  async skillGap(candidateId, jobId) {
    await delay(200);
    const account = currentAccount();
    if (account.role === 'CANDIDATE' && account.id !== candidateId) throw new HttpError(403);
    const profile = findProfile(candidateId);
    if (profile?.cvAnalysisStatus !== 'DONE') throw new HttpError(404, 'Aucun CV analysé pour ce candidat.');
    return { missingSkills: missingSkills(profile, findJob(jobId)) };
  },

  async interviewQuestions(candidateId, jobId) {
    await delay(500);
    requireRole('RECRUITER');
    const job = findJob(jobId);
    const profile = findProfile(candidateId);
    if (!profile || profile.cvAnalysisStatus !== 'DONE') {
      throw new HttpError(422, 'CV du candidat non analysé : impossible de préparer des questions personnalisées.');
    }
    return generateInterviewQuestions(profile, job);
  },

  async summary(candidateId, jobId) {
    await delay(300);
    requireRole('RECRUITER');
    const job = findJob(jobId);
    const profile = findProfile(candidateId);
    if (!profile || profile.cvAnalysisStatus !== 'DONE') throw new HttpError(422, 'CV du candidat non analysé : résumé impossible.');
    const last = profile.experiences[0];
    const missing = missingSkills(profile, job);
    const owned = job.requiredSkills.map((s) => s.name).filter((name) => !missing.includes(name));
    return {
      profile: last ? `${last.title} chez ${last.company}.` : 'Profil sans expérience professionnelle indiquée.',
      strengths: owned.length ? `Compétences de l’offre présentes : ${owned.join(', ')}.` : 'Aucune compétence demandée n’apparaît dans le CV.',
      concerns: missing.length ? `À vérifier : ${missing.join(', ')}.` : 'Aucun écart relevé entre le CV et les critères de l’offre.',
      engine: 'rules',
    };
  },

  async evaluations(applicationId, asked) {
    await delay();
    const { application } = canReadNotes(applicationId);
    const current = application.interviewRound ?? 1;
    const round = asked ?? current;
    const evaluations = db.evaluations.filter((e) => e.applicationId === applicationId && (e.round ?? 1) === round);
    return { ...clone(summarizeEvaluations(applicationId, evaluations, round === current ? gridOf(application) : [])), round };
  },

  async saveEvaluation(applicationId, { scores, opinion, recommendation }) {
    await delay();
    const account = requireRole('RECRUITER');
    const application = findApplication(applicationId);
    assertOwnsJob(account.id, application.jobId);
    if (!isEvaluable(application.interview)) {
      throw new HttpError(409, 'L’entretien doit être confirmé (ou passé) pour être évalué.');
    }
    const grid = gridOf(application);
    const keys = Object.keys(scores ?? {});
    if (keys.length !== grid.length || grid.some((c) => !keys.includes(c.key))) {
      throw new HttpError(400, 'Notez chaque critère de la grille.');
    }
    if (grid.some((c) => !Number.isInteger(scores[c.key]) || scores[c.key] < 1 || scores[c.key] > 5)) {
      throw new HttpError(400, 'Chaque critère se note de 1 à 5.');
    }
    const fieldErrors: Record<string, string> = {};
    if (!opinion?.trim()) fieldErrors.opinion = 'L’avis est obligatoire.';
    else if (opinion.trim().length > OPINION_MAX) fieldErrors.opinion = `L’avis ne doit pas dépasser ${OPINION_MAX} caractères.`;
    if (!recommendation) fieldErrors.recommendation = 'Choisissez une recommandation.';
    if (Object.keys(fieldErrors).length) throw new HttpError(400, 'La requête contient des champs invalides', fieldErrors);
    const at = now();
    const round = application.interviewRound ?? 1;
    let evaluation = db.evaluations.find(
      (e) => e.applicationId === applicationId && e.authorId === account.id && (e.round ?? 1) === round,
    );
    if (!evaluation) {
      evaluation = { id: uuid(), applicationId, authorId: account.id, round, scores, opinion: '', recommendation, createdAt: at, updatedAt: at };
      db.evaluations.push(evaluation);
    }
    Object.assign(evaluation, { scores: { ...scores }, opinion: opinion.trim(), recommendation, updatedAt: at });
    save();
    return clone(evaluation);
  },
};
