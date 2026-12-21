import { HttpError } from '../../lib/errors';
import { REVIEW_COMMENT_MAX, REVIEW_CRITERIA, REVIEW_REASON_MAX } from '../../lib/reviews';
import type { ModeratedReview, MyReview, PublicReview } from '../../types';
import type { ReviewsApi } from '../reviews';
import type { MockDb } from './seed';
import { audit, clone, currentAccount, db, delay, findJob, now, requireRole, save, uuid } from './store';

type Stored = MockDb['reviews'][number];

const toPublic = ({ id, ratings, comment, createdAt }: Stored): PublicReview => clone({ id, ratings, comment, createdAt });
const toMine = (r: Stored): MyReview => ({
  ...toPublic(r),
  applicationId: r.applicationId,
  companyId: r.companyId,
  status: r.status,
  moderationReason: r.moderationReason,
});
const toModerated = (r: Stored): ModeratedReview => ({
  ...toPublic(r),
  companyId: r.companyId,
  status: r.status,
  reportedAt: r.reportedAt,
  reportReason: r.reportReason,
  moderatedAt: r.moderatedAt,
  moderationReason: r.moderationReason,
});

const average = (values: number[]) =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;

const newestFirst = (a: Stored, b: Stored) => b.createdAt.localeCompare(a.createdAt);
const slice = (list: Stored[], page: number, size: number) => list.slice(page * size, (page + 1) * size);

export const mockReviewsApi: ReviewsApi = {
  async post(applicationId, { ratings, comment }) {
    await delay();
    const account = requireRole('CANDIDATE');
    const application = db.applications.find((a) => a.id === applicationId);
    if (!application) throw new HttpError(404, 'Candidature introuvable.');
    if (application.candidateId !== account.id) throw new HttpError(403);
    if (application.status !== 'ACCEPTED' && application.status !== 'REJECTED') {
      throw new HttpError(403, 'Vous pourrez donner votre avis une fois votre candidature acceptée ou refusée.');
    }
    if (REVIEW_CRITERIA.some(({ key }) => !Number.isInteger(ratings[key]) || ratings[key] < 1 || ratings[key] > 5)) {
      throw new HttpError(400, 'Chaque critère se note de 1 à 5.');
    }
    if (!comment.trim() || comment.length > REVIEW_COMMENT_MAX) {
      throw new HttpError(400, 'Requête invalide', { comment: `Entre 1 et ${REVIEW_COMMENT_MAX} caractères` });
    }
    if (db.reviews.some((r) => r.applicationId === applicationId)) {
      throw new HttpError(409, 'Vous avez déjà donné votre avis pour cette candidature.');
    }
    const review: Stored = {
      id: uuid(),
      applicationId,
      candidateId: account.id,
      companyId: findJob(application.jobId).companyId,
      ratings: { ...ratings },
      comment: comment.trim(),
      status: 'PENDING',
      createdAt: now(),
      reportedAt: null,
      reportReason: null,
      moderatedAt: null,
      moderationReason: null,
    };
    db.reviews.push(review);
    save();
    return toMine(review);
  },

  async mine() {
    await delay();
    const account = requireRole('CANDIDATE');
    return db.reviews.filter((r) => r.candidateId === account.id).sort(newestFirst).map(toMine);
  },

  async ofCompany(companyId, page = 0, size = 5) {
    await delay();
    currentAccount();
    const published = db.reviews.filter((r) => r.companyId === companyId && r.status === 'PUBLISHED').sort(newestFirst);
    return {
      companyId,
      count: published.length,
      overallAverage: average(published.flatMap((r) => Object.values(r.ratings))),
      criteria: REVIEW_CRITERIA.map(({ key, label }) => ({ key, label, average: average(published.map((r) => r.ratings[key])) })),
      content: slice(published, page, size).map(toPublic),
      page,
      size,
      totalPages: Math.ceil(published.length / size),
    };
  },

  async report(reviewId, reason) {
    await delay();
    currentAccount();
    const review = db.reviews.find((r) => r.id === reviewId && r.status === 'PUBLISHED');
    if (!review) throw new HttpError(404, 'Avis introuvable.');
    if (!reason.trim() || reason.length > REVIEW_REASON_MAX) {
      throw new HttpError(400, 'Requête invalide', { reason: `Entre 1 et ${REVIEW_REASON_MAX} caractères` });
    }
    if (!review.reportedAt) Object.assign(review, { reportedAt: now(), reportReason: reason.trim() });
    save();
  },

  async queue(status, page = 0, size = 20) {
    await delay();
    requireRole('ADMIN');
    const found = db.reviews
      .filter((r) => (status === 'REPORTED' ? r.reportedAt : r.status === status))
      .sort((a, b) => -newestFirst(a, b));
    return {
      content: slice(found, page, size).map(toModerated),
      page,
      size,
      totalElements: found.length,
      totalPages: Math.ceil(found.length / size),
    };
  },

  async moderate(reviewId, status, reason) {
    await delay();
    const admin = requireRole('ADMIN');
    const review = db.reviews.find((r) => r.id === reviewId);
    if (!review) throw new HttpError(404, 'Avis introuvable.');
    Object.assign(review, {
      status,
      reportedAt: null,
      reportReason: null,
      moderatedAt: now(),
      moderationReason: status === 'HIDDEN' ? reason?.trim() || null : null,
    });
    audit(status === 'HIDDEN' ? 'COMPANY_REVIEW_HIDDEN' : 'COMPANY_REVIEW_PUBLISHED', 'COMPANY_REVIEW', reviewId, admin.id);
    save();
    return toModerated(review);
  },
};
