import { HttpError } from '../../lib/errors';
import type { FairnessDimension, FairnessReport, HumanReview, TeamHumanReview } from '../../types';
import type { FairnessApi } from '../fairness';
import type { MockDb } from './seed';
import { audit, clone, db, delay, identityHidden, now, recruiterCompany, requireRole, save, uuid } from './store';

type Stored = MockDb['humanReviews'][number];

/**
 * The demo has a dozen applications, too few for statistics: the comparison by group shows a fixed example of 184
 * applications, while the human reviews are the real ones of the demo.
 */
const EXAMPLE: Omit<FairnessReport, 'humanReviews'> = {
  applications: 184,
  scored: 180,
  averageScore: 64.2,
  minGroupSize: 5,
  dimensions: [
    {
      key: 'EDUCATION',
      usedByScore: true,
      groups: [
        { key: 'BAC_2', applications: 18, candidates: 17, averageScore: 52.4, interviewRate: 27.8, acceptanceRate: 14.3 },
        { key: 'BAC_3', applications: 61, candidates: 55, averageScore: 61.8, interviewRate: 36.1, acceptanceRate: 24 },
        { key: 'BAC_5', applications: 84, candidates: 78, averageScore: 69.5, interviewRate: 39.3, acceptanceRate: 25.8 },
      ],
      hiddenApplications: 4,
      unknownApplications: 17,
      gaps: [
        { measure: 'SCORE', group: 'BAC_2', value: 52.4, reference: 'BAC_5', referenceValue: 69.5, level: 'WATCH' },
        { measure: 'INTERVIEW', group: 'BAC_2', value: 27.8, reference: 'BAC_5', referenceValue: 39.3, level: 'WATCH' },
        { measure: 'ACCEPTANCE', group: 'BAC_2', value: 14.3, reference: 'BAC_5', referenceValue: 25.8, level: 'WATCH' },
      ],
    },
    {
      key: 'LOCATION',
      usedByScore: false,
      groups: [
        { key: 'Tunis', applications: 88, candidates: 81, averageScore: 65.1, interviewRate: 45.5, acceptanceRate: 25.6 },
        { key: 'Sfax', applications: 47, candidates: 44, averageScore: 64.6, interviewRate: 21.3, acceptanceRate: 22.2 },
        { key: 'Sousse', applications: 24, candidates: 22, averageScore: 62.9, interviewRate: 41.7, acceptanceRate: null },
      ],
      hiddenApplications: 16,
      unknownApplications: 9,
      gaps: [{ measure: 'INTERVIEW', group: 'Sfax', value: 21.3, reference: 'Tunis', referenceValue: 45.5, level: 'ALERT' }],
    },
    {
      key: 'EXPERIENCE',
      usedByScore: true,
      groups: [
        { key: 'UNDER_2', applications: 39, candidates: 37, averageScore: 60.2, interviewRate: 35.9, acceptanceRate: 23.5 },
        { key: 'FROM_2_TO_5', applications: 66, candidates: 60, averageScore: 65.7, interviewRate: 39.4, acceptanceRate: 25 },
        { key: 'FROM_5_TO_8', applications: 43, candidates: 40, averageScore: 66.9, interviewRate: 37.2, acceptanceRate: 26.3 },
        { key: 'OVER_8', applications: 21, candidates: 20, averageScore: 63.8, interviewRate: 38.1, acceptanceRate: 22.2 },
      ],
      hiddenApplications: 0,
      unknownApplications: 15,
      gaps: [],
    },
  ],
  engines: [
    { engine: 'rules', model: null, scores: 121, averageScore: 63.6, firstAt: '2026-10-02T08:00:00Z', lastAt: '2026-12-24T15:20:00Z' },
    { engine: 'llm', model: 'qwen2.5:3b', scores: 42, averageScore: 66.8, firstAt: '2026-11-12T09:00:00Z', lastAt: '2026-12-02T10:05:00Z' },
    { engine: null, model: null, scores: 17, averageScore: 62.1, firstAt: null, lastAt: null },
  ],
};

const emptyDimension = ({ key, usedByScore }: FairnessDimension, applications: number): FairnessDimension => ({
  key,
  usedByScore,
  groups: [],
  hiddenApplications: applications,
  unknownApplications: 0,
  gaps: [],
});

const applicationOf = (review: Stored) => db.applications.find((a) => a.id === review.applicationId)!;
const companyOf = (review: Stored) => db.jobs.find((j) => j.id === applicationOf(review).jobId)?.companyId;

const toMine = ({ candidateId: _candidate, answeredBy: _recruiter, ...review }: Stored): HumanReview => clone(review);

function toTeam(review: Stored): TeamHumanReview {
  const application = applicationOf(review);
  return {
    ...clone(review),
    jobId: application.jobId,
    anonymous: Boolean(application.anonymous),
    applicationStatus: application.status,
    score: application.matchScore?.score ?? null,
    decidedBy: application.status === 'REJECTED' ? (application.statusHistory.at(-1)?.changedBy ?? null) : null,
  };
}

/** Latest first. */
const reviewsOf = (applicationId: string) =>
  db.humanReviews.filter((r) => r.applicationId === applicationId).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));

export const mockFairnessApi: FairnessApi = {
  async report({ jobId } = {}) {
    await delay();
    const account = requireRole('RECRUITER', 'ADMIN');
    const company = account.role === 'ADMIN' ? null : recruiterCompany(account.id);
    if (account.role === 'RECRUITER' && !company) throw new HttpError(403, 'Rejoignez d’abord une entreprise.');
    const asked = db.humanReviews.filter(
      (r) => (!company || companyOf(r) === company.id) && (!jobId || applicationOf(r).jobId === jobId),
    );
    const answered = asked.filter((r) => r.answeredAt);
    const days = answered.map((r) => (Date.parse(r.answeredAt!) - Date.parse(r.requestedAt)) / 86_400_000);
    const humanReviews = {
      pending: asked.length - answered.length,
      answered: answered.length,
      changed: answered.filter((r) => r.outcome !== 'CONFIRMED').length,
      averageAnswerDays: days.length ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10 : null,
    };
    if (!jobId) return { ...clone(EXAMPLE), humanReviews };
    const applications = db.applications.filter((a) => a.jobId === jobId && a.status !== 'WITHDRAWN');
    const scores = applications.flatMap((a) => (a.matchScore ? [a.matchScore.score] : []));
    const averageScore = scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null;
    return {
      applications: applications.length,
      scored: scores.length,
      averageScore,
      minGroupSize: EXAMPLE.minGroupSize,
      dimensions: EXAMPLE.dimensions.map((d) => emptyDimension(d, applications.length)),
      engines: averageScore === null ? [] : [{ engine: 'rules', model: null, scores: scores.length, averageScore, firstAt: null, lastAt: null }],
      humanReviews,
    };
  },

  async askReview(applicationId, reason) {
    await delay();
    const account = requireRole('CANDIDATE');
    const application = db.applications.find((a) => a.id === applicationId);
    if (!application) throw new HttpError(404, 'Candidature introuvable.');
    if (application.candidateId !== account.id) throw new HttpError(403);
    const rejected = application.status === 'REJECTED';
    if (['ACCEPTED', 'WITHDRAWN'].includes(application.status) || (!rejected && !application.matchScore)) {
      throw new HttpError(409, 'Il n’y a ni score ni refus à réexaminer pour cette candidature.');
    }
    const last = reviewsOf(applicationId)[0];
    if (last && !last.answeredAt) throw new HttpError(409, 'Une revue humaine est déjà demandée pour cette candidature.');
    if (last && !(rejected && application.statusHistory.at(-1)!.changedAt > last.answeredAt!)) {
      throw new HttpError(409, 'Cette candidature a déjà été réexaminée.');
    }
    const review: Stored = {
      id: uuid(),
      applicationId,
      candidateId: account.id,
      reason: reason.trim() || null,
      requestedAt: now(),
      answeredAt: null,
      answeredBy: null,
      outcome: null,
      message: null,
    };
    db.humanReviews.push(review);
    audit('HUMAN_REVIEW_REQUESTED', 'APPLICATION', applicationId, account.id);
    save();
    return toMine(review);
  },

  async myReviews() {
    await delay();
    const account = requireRole('CANDIDATE');
    return db.humanReviews
      .filter((r) => r.candidateId === account.id)
      .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
      .map(toMine);
  },

  async reviews(jobId) {
    await delay();
    const company = recruiterCompany(requireRole('RECRUITER').id);
    return db.humanReviews
      .filter((r) => company && companyOf(r) === company.id && (!jobId || applicationOf(r).jobId === jobId))
      .filter((r) => r.answeredAt || applicationOf(r).status !== 'WITHDRAWN')
      .sort((a, b) =>
        a.answeredAt && b.answeredAt
          ? b.answeredAt.localeCompare(a.answeredAt)
          : Number(Boolean(a.answeredAt)) - Number(Boolean(b.answeredAt)) || a.requestedAt.localeCompare(b.requestedAt),
      )
      .map(toTeam);
  },

  async answer(reviewId, outcome, message) {
    await delay();
    const account = requireRole('RECRUITER');
    const review = db.humanReviews.find((r) => r.id === reviewId);
    if (!review) throw new HttpError(404, 'Demande de revue introuvable.');
    if (companyOf(review) !== recruiterCompany(account.id)?.id) throw new HttpError(403);
    const application = applicationOf(review);
    if (review.answeredAt) throw new HttpError(409, 'Cette demande a déjà reçu une réponse.');
    if (application.status === 'WITHDRAWN') throw new HttpError(409, 'Le candidat a retiré sa candidature.');
    if (outcome === 'REOPENED' && application.status !== 'REJECTED') throw new HttpError(409, 'Seule une candidature refusée peut être rouverte.');
    if (outcome === 'SCORE_SET_ASIDE' && !application.matchScore) throw new HttpError(409, 'Cette candidature n’a pas de score à écarter.');
    if (!message.trim()) throw new HttpError(400, 'Requête invalide', { message: 'L’explication au candidat est obligatoire' });
    Object.assign(review, { outcome, message: message.trim(), answeredAt: now(), answeredBy: account.id });
    if (outcome === 'REOPENED') {
      if (!identityHidden(application)) application.anonymous = false; // the team already knows who it is
      application.status = 'IN_REVIEW';
      application.statusHistory.push({ status: 'IN_REVIEW', changedAt: now(), changedBy: account.id, message: message.trim() });
      audit('APPLICATION_STATUS_CHANGED', 'APPLICATION', application.id, account.id);
    }
    audit('HUMAN_REVIEW_ANSWERED', 'APPLICATION', application.id, account.id);
    save();
    return toTeam(review);
  },
};
