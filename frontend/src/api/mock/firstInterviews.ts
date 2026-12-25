import { HttpError } from '../../lib/errors';
import type {
  Application, FirstInterviewNote, FirstInterviewNotes, FirstInterviewQuestion, FirstInterviewReview, FirstInterviewStatus, FirstInterviewSummary,
  FirstInterviewMode, MyFirstInterview, TeamFirstInterview,
} from '../../types';
import type { FirstInterviewsApi, FirstInterviewSetupRequest } from '../firstInterviews';
import { answerChecks, followUpFor } from './practice';
import { audit, clone, db, delay, findJob, now, recruiterCompany, requireRole, save } from './store';

export type StoredSetup = FirstInterviewSetupRequest;

export interface StoredFirstInterview {
  applicationId: string;
  jobId: string;
  companyId: string;
  candidateId: string;
  jobTitle: string;
  status: FirstInterviewStatus;
  mode: FirstInterviewMode | null;
  questions: FirstInterviewQuestion[];
  followUps: number;
  daysToAnswer: number;
  retentionDays: number;
  expiresAt: string;
  deleteAfter: string;
  withoutAiOnly: boolean;
  consentAt: string | null;
  completedAt: string | null;
  pendingFollowUp: string | null;
  exchanges: { question: number; text: string; followUp: boolean; answer: string; answeredAt: string }[];
  notes: FirstInterviewNotes | null;
  review: FirstInterviewReview | null;
}

/** Same questions as AiInterviewSetup.proposed. */
export const PROPOSED: StoredSetup = {
  enabled: false,
  autoInvite: false,
  questions: [
    { criterion: 'Motivation', text: 'Qu’est-ce qui vous attire dans ce poste, et pourquoi maintenant ?' },
    { criterion: 'Expérience', text: 'Racontez une mission ou un projet proche de ce poste : qu’avez-vous fait vous-même, et avec quel résultat ?' },
    { criterion: 'Résolution de problèmes', text: 'Décrivez un problème difficile que vous avez rencontré : comment l’avez-vous résolu ?' },
    { criterion: 'Travail en équipe', text: 'Racontez un désaccord dans une équipe : comment avez-vous avancé ensemble ?' },
  ],
  followUps: 1,
  daysToAnswer: 7,
  retentionDays: 180,
};

const conflict = (message: string) => new HttpError(409, message);
const inDays = (days: number, from = Date.now()) => new Date(from + days * 86_400_000).toISOString();
const running = (status: FirstInterviewStatus) => status === 'INVITED' || status === 'IN_PROGRESS';
const expired = (i: StoredFirstInterview) => running(i.status) && i.expiresAt < now();
const ongoing = (a?: Application) => Boolean(a && ['RECEIVED', 'IN_REVIEW', 'INTERVIEW'].includes(a.status));
const applicationOf = (id: string) => db.applications.find((a) => a.id === id);

function current(i: StoredFirstInterview) {
  const step = i.exchanges.length;
  const last = i.exchanges.at(-1);
  if (i.pendingFollowUp && last) return { step, question: last.question, text: i.pendingFollowUp, followUp: true };
  const question = last ? last.question + 1 : 0;
  return question < i.questions.length ? { step, question, text: i.questions[question].text, followUp: false } : null;
}

export function toMyInterview(i: StoredFirstInterview): MyFirstInterview {
  const application = applicationOf(i.applicationId);
  const open = running(i.status) && !expired(i) && ongoing(application);
  const next = open && i.status === 'IN_PROGRESS' && i.mode === 'AI' ? current(i) : null;
  const { applicationId, jobId, jobTitle, status, mode, expiresAt, followUps, retentionDays, withoutAiOnly, consentAt, completedAt, deleteAfter, notes } = i;
  return clone({
    applicationId, jobId, jobTitle, status, mode, open, expiresAt, followUps, retentionDays, withoutAiOnly, consentAt, completedAt, deleteAfter, notes,
    expired: expired(i),
    anonymous: Boolean(application?.anonymous),
    questions: i.questions.length,
    voiceConsent: false, // the demo has no transcription
    current: next && { ...next, criterion: i.questions[next.question].criterion },
    form: open && i.status === 'IN_PROGRESS' && mode === 'WITHOUT_AI' ? i.questions : null,
    exchanges: i.exchanges.map((e, step) => ({ ...e, step, recorded: false })),
  });
}

const toSummary = (i: StoredFirstInterview): FirstInterviewSummary => ({
  applicationId: i.applicationId, status: i.status, mode: i.mode, expired: expired(i), expiresAt: i.expiresAt, completedAt: i.completedAt, reviewed: i.review !== null,
});

function toTeam(i: StoredFirstInterview): TeamFirstInterview {
  const { applicationId, jobId, candidateId, jobTitle, status, mode, expiresAt, completedAt, deleteAfter, questions, notes, review } = i;
  return clone({
    applicationId, jobId, candidateId, jobTitle, status, mode, expiresAt, completedAt, deleteAfter, questions, notes, review,
    expired: expired(i),
    anonymous: Boolean(applicationOf(applicationId)?.anonymous),
    exchanges: status === 'COMPLETED' ? i.exchanges.map(({ question, text, followUp, answer }) => ({ question, text, followUp, answer, recorded: false })) : [],
    notesPending: false,
  });
}

/** Simplified rules of ai-service (AI-INT-05). */
export function noteOf(question: FirstInterviewQuestion, answers: string[]): FirstInterviewNote {
  const { criterion } = question;
  const answer = answers.filter((a) => a.trim()).join('\n');
  const checks = answerChecks({ question: question.text, skills: [], answer });
  if (!checks) return { criterion, level: 'NONE', evidence: [], missing: [] };
  const sentences = answer.split(/(?<=[.!?…])\s+|\n+/).filter((s) => s.split(' ').length > 3);
  const result = checks.result ? sentences.find((s) => /\d|résultat|gagn|réduit|amélior|appris/i.test(s)) : undefined;
  const action = sentences.find((s) => s !== result && /j['’]ai/i.test(s));
  const met = Number(checks.example) + Number(checks.result);
  return {
    criterion,
    level: !checks.relevant ? 'TO_CHECK' : met === 2 ? 'SOLID' : met ? 'PARTIAL' : 'WEAK',
    evidence: [...(result ? [{ quote: result, shows: 'RESULT' as const }] : []), ...(action ? [{ quote: action, shows: 'ACTION' as const }] : [])],
    missing: checks.relevant ? [...(checks.example ? [] : ['SITUATION' as const]), ...(checks.result ? [] : ['RESULT' as const])] : [],
  };
}

function complete(i: StoredFirstInterview) {
  Object.assign(i, { status: 'COMPLETED', completedAt: now(), deleteAfter: inDays(i.retentionDays) });
}

/** Called for each new application as well (`autoInvite`). */
function invite(application: Application, setup: StoredSetup) {
  if (!ongoing(application)) throw conflict('Cette candidature n’est plus en cours');
  const known = db.firstInterviews.find((i) => i.applicationId === application.id);
  if (known && !expired(known)) throw conflict(running(known.status) ? 'Ce candidat est déjà invité' : 'Ce candidat a déjà passé son premier entretien');
  const job = findJob(application.jobId);
  const interview: StoredFirstInterview = known ?? {
    applicationId: application.id, jobId: job.id, companyId: job.companyId, candidateId: application.candidateId, jobTitle: job.title,
    status: 'INVITED', mode: null, questions: clone(setup.questions), followUps: setup.followUps, daysToAnswer: setup.daysToAnswer,
    retentionDays: setup.retentionDays, expiresAt: '', deleteAfter: '', withoutAiOnly: false, consentAt: null, completedAt: null, pendingFollowUp: null,
    exchanges: [], notes: null, review: null,
  };
  interview.expiresAt = inDays(setup.daysToAnswer);
  interview.deleteAfter = inDays(setup.daysToAnswer + interview.retentionDays);
  if (!known) db.firstInterviews.push(interview);
  return interview;
}

export function inviteAutomatically(application: Application) {
  const setup = db.firstInterviewSetups[application.jobId];
  if (setup?.enabled && setup.autoInvite) invite(application, setup);
}

function ownJob(jobId: string) {
  const account = requireRole('RECRUITER');
  if (findJob(jobId).companyId !== recruiterCompany(account.id)?.id) throw new HttpError(403, 'Cette offre n’appartient pas à votre entreprise');
  return account;
}

function teamInterview(applicationId: string) {
  const account = requireRole('RECRUITER');
  const found = db.firstInterviews.find((i) => i.applicationId === applicationId);
  if (!found) throw new HttpError(404, 'Aucun premier entretien pour cette candidature');
  if (found.companyId !== recruiterCompany(account.id)?.id) throw new HttpError(403, 'Cette candidature n’appartient pas à votre entreprise');
  return { account, interview: found };
}

function myInterview(applicationId: string) {
  const { id } = requireRole('CANDIDATE');
  const found = db.firstInterviews.find((i) => i.applicationId === applicationId && i.candidateId === id);
  if (!found) throw new HttpError(404, 'Aucun premier entretien pour cette candidature');
  return found;
}

function openInterview(applicationId: string, mode?: FirstInterviewMode) {
  const interview = myInterview(applicationId);
  if (!toMyInterview(interview).open) throw conflict(expired(interview) ? 'Le délai de réponse est dépassé' : 'Cet entretien est terminé');
  if (mode && (interview.status !== 'IN_PROGRESS' || interview.mode !== mode)) throw conflict('Choisissez d’abord comment répondre');
  return interview;
}

export const mockFirstInterviewsApi: FirstInterviewsApi = {
  async announcement(jobId) {
    await delay(100);
    const setup = db.firstInterviewSetups[jobId];
    return setup?.enabled
      ? { enabled: true, questions: setup.questions.length, daysToAnswer: setup.daysToAnswer, retentionDays: setup.retentionDays }
      : { enabled: false, questions: 0, daysToAnswer: 0, retentionDays: 0 };
  },

  async setup(jobId) {
    await delay();
    ownJob(jobId);
    const saved = db.firstInterviewSetups[jobId];
    return clone({ jobId, saved: Boolean(saved), ...(saved ?? PROPOSED) });
  },

  async saveSetup(jobId, setup) {
    await delay();
    const account = ownJob(jobId);
    db.firstInterviewSetups[jobId] = clone({ ...setup, autoInvite: setup.enabled && setup.autoInvite });
    audit('AI_INTERVIEW_CONFIGURED', 'JOB', jobId, account.id);
    save();
    return clone({ jobId, saved: true, ...db.firstInterviewSetups[jobId] });
  },

  async invite(jobId, applicationIds) {
    await delay();
    const account = ownJob(jobId);
    const setup = db.firstInterviewSetups[jobId];
    if (!setup?.enabled) throw conflict('Activez d’abord le premier entretien de cette offre');
    const invited: FirstInterviewSummary[] = [];
    const failed: { applicationId: string; error: string }[] = [];
    for (const applicationId of applicationIds) {
      try {
        const application = db.applications.find((a) => a.id === applicationId && a.jobId === jobId);
        if (!application) throw new HttpError(404, 'Candidature introuvable');
        invited.push(toSummary(invite(application, setup)));
        audit('AI_INTERVIEW_INVITED', 'APPLICATION', applicationId, account.id);
      } catch (error) {
        failed.push({ applicationId, error: (error as HttpError).message });
      }
    }
    save();
    return { invited, failed };
  },

  async ofJob(jobId) {
    await delay();
    ownJob(jobId);
    return db.firstInterviews.filter((i) => i.jobId === jobId).map(toSummary);
  },

  async ofApplication(applicationId) {
    await delay();
    return toTeam(teamInterview(applicationId).interview);
  },

  async review(applicationId, ratings, comment) {
    await delay();
    const { account, interview } = teamInterview(applicationId);
    if (interview.status !== 'COMPLETED') throw conflict('Le candidat n’a pas encore terminé son entretien');
    interview.review = { ratings: clone(ratings), comment, reviewedBy: account.id, reviewedAt: now() };
    audit('AI_INTERVIEW_REVIEWED', 'APPLICATION', applicationId, account.id);
    save();
    return toTeam(interview);
  },

  async recording() {
    await delay();
    throw new HttpError(404, 'Enregistrement introuvable');
  },

  async mine() {
    await delay();
    const { id } = requireRole('CANDIDATE');
    return db.firstInterviews.filter((i) => i.candidateId === id).map(toMyInterview);
  },

  async my(applicationId) {
    await delay();
    return toMyInterview(myInterview(applicationId));
  },

  async start(applicationId, mode) {
    await delay();
    const interview = openInterview(applicationId);
    if (interview.status !== 'INVITED') throw conflict('Cet entretien est déjà commencé');
    if (mode === 'AI' && interview.withoutAiOnly) throw conflict('Vous avez retiré votre accord : répondez sans IA');
    Object.assign(interview, { status: 'IN_PROGRESS', mode, consentAt: mode === 'AI' ? now() : null });
    audit(mode === 'AI' ? 'AI_INTERVIEW_CONSENT_GIVEN' : 'AI_INTERVIEW_REFUSED', 'APPLICATION', applicationId, interview.candidateId);
    save();
    return toMyInterview(interview);
  },

  async answer(applicationId, step, answer) {
    await delay(500);
    const interview = openInterview(applicationId, 'AI');
    const asked = current(interview)!;
    if (step !== asked.step) throw conflict('Cette réponse est déjà enregistrée : rechargez la page');
    interview.exchanges.push({ question: asked.question, text: asked.text, followUp: asked.followUp, answer: answer.trim(), answeredAt: now() });
    const topic = interview.exchanges.filter((e) => e.question === asked.question);
    const more = answer.trim() && topic.length <= interview.followUps;
    interview.pendingFollowUp = more
      ? followUpFor(interview.questions[asked.question].text, topic.map((e) => e.answer).join('\n'), interview.exchanges.map((e) => e.text))
      : null;
    if (!current(interview)) {
      complete(interview);
      interview.notes = {
        criteria: interview.questions.map((q, at) => noteOf(q, interview.exchanges.filter((e) => e.question === at).map((e) => e.answer))),
        engine: 'rules',
        preparedAt: now(),
      };
    }
    save();
    return toMyInterview(interview);
  },

  async submitForm(applicationId, answers) {
    await delay();
    const interview = openInterview(applicationId, 'WITHOUT_AI');
    if (answers.every((a) => !a.trim())) throw new HttpError(400, 'Répondez à au moins une question');
    interview.exchanges = interview.questions.map((q, question) => ({ question, text: q.text, followUp: false, answer: answers[question].trim(), answeredAt: now() }));
    complete(interview);
    save();
    return toMyInterview(interview);
  },

  async withdrawConsent(applicationId) {
    await delay();
    const interview = myInterview(applicationId);
    if (interview.mode !== 'AI' || interview.status === 'ERASED') throw conflict('Il n’y a pas d’accord à retirer');
    const open = ongoing(applicationOf(applicationId));
    Object.assign(interview, {
      status: open ? 'INVITED' : 'ERASED', mode: null, consentAt: null, completedAt: null, withoutAiOnly: true, pendingFollowUp: null,
      exchanges: [], notes: null, review: null,
    });
    if (open) {
      interview.expiresAt = [interview.expiresAt, inDays(interview.daysToAnswer)].sort()[1];
      interview.deleteAfter = inDays(interview.retentionDays, Date.parse(interview.expiresAt));
    }
    audit('AI_INTERVIEW_CONSENT_WITHDRAWN', 'APPLICATION', applicationId, interview.candidateId);
    save();
    return toMyInterview(interview);
  },
};
