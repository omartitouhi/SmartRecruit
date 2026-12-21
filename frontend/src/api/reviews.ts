import type { CompanyReviews, ModeratedReview, MyReview, PaginatedResponse, ReviewRatings, ReviewStatus } from '../types';
import { apiClient, isMocked } from './client';
import { mockReviewsApi } from './mock/reviews';

/** File de modération : un statut, ou les avis publiés signalés. */
export type ReviewQueue = ReviewStatus | 'REPORTED';

export interface ReviewsApi {
  /** Candidature ACCEPTED ou REJECTED seulement (403 sinon) ; 409 si un avis existe déjà pour elle. */
  post(applicationId: string, review: { ratings: ReviewRatings; comment: string }): Promise<MyReview>;
  mine(): Promise<MyReview[]>;
  /** Avis publiés, plus récents d'abord, avec les moyennes ; connexion obligatoire. */
  ofCompany(companyId: string, page?: number, size?: number): Promise<CompanyReviews>;
  /** L'avis reste visible jusqu'à la décision de l'administration. */
  report(reviewId: string, reason: string): Promise<void>;
  /** Admin. */
  queue(status: ReviewQueue, page?: number, size?: number): Promise<PaginatedResponse<ModeratedReview>>;
  /** Admin : publie ou masque ; la décision est tracée dans le journal d'audit. */
  moderate(reviewId: string, status: 'PUBLISHED' | 'HIDDEN', reason?: string): Promise<ModeratedReview>;
}

// application-service — API_CONTRACTS.md §3.
export const httpReviewsApi: ReviewsApi = {
  async post(applicationId, review) {
    return (await apiClient.post<MyReview>(`/applications/${applicationId}/review`, review)).data;
  },
  async mine() {
    return (await apiClient.get<MyReview[]>('/applications/reviews/me')).data;
  },
  async ofCompany(companyId, page = 0, size = 5) {
    return (await apiClient.get<CompanyReviews>('/applications/reviews', { params: { companyId, page, size } })).data;
  },
  async report(reviewId, reason) {
    await apiClient.post(`/applications/reviews/${reviewId}/report`, { reason });
  },
  async queue(status, page = 0, size = 20) {
    const params = { status, page, size };
    return (await apiClient.get<PaginatedResponse<ModeratedReview>>('/applications/reviews/moderation', { params })).data;
  },
  async moderate(reviewId, status, reason) {
    const body = { status, ...(reason?.trim() ? { reason: reason.trim() } : {}) };
    return (await apiClient.patch<ModeratedReview>(`/applications/reviews/${reviewId}/moderation`, body)).data;
  },
};

export const reviewsApi: ReviewsApi = isMocked('applications') ? mockReviewsApi : httpReviewsApi;
