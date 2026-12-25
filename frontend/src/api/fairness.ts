import type { FairnessReport, HumanReview, HumanReviewOutcome, TeamHumanReview } from '../types';
import { apiClient, isMocked } from './client';
import { mockFairnessApi } from './mock/fairness';

export interface FairnessQuery {
  jobId?: string;
  /** Jours inclus (AAAA-MM-JJ) de dépôt des candidatures. */
  from?: string;
  to?: string;
}

export interface FairnessApi {
  /** Recruteur : son entreprise (403 sans entreprise) ; admin : toute la plateforme. */
  report(query?: FairnessQuery): Promise<FairnessReport>;
  /** Candidat : 409 sans score ni refus à réexaminer, ou si la demande existe déjà. */
  askReview(applicationId: string, reason: string): Promise<HumanReview>;
  myReviews(): Promise<HumanReview[]>;
  /** Demandes reçues par l'entreprise du recruteur, celles en attente d'abord. */
  reviews(jobId?: string): Promise<TeamHumanReview[]>;
  /** L'explication est envoyée au candidat ; REOPENED remet une candidature refusée à l'étude. */
  answer(reviewId: string, outcome: HumanReviewOutcome, message: string): Promise<TeamHumanReview>;
}

// application-service — API_CONTRACTS.md §3.
export const httpFairnessApi: FairnessApi = {
  async report(query = {}) {
    return (await apiClient.get<FairnessReport>('/applications/fairness', { params: query })).data;
  },
  async askReview(applicationId, reason) {
    const body = reason.trim() ? { reason: reason.trim() } : {};
    return (await apiClient.post<HumanReview>(`/applications/${applicationId}/human-review`, body)).data;
  },
  async myReviews() {
    return (await apiClient.get<HumanReview[]>('/applications/human-reviews/me')).data;
  },
  async reviews(jobId) {
    return (await apiClient.get<TeamHumanReview[]>('/applications/human-reviews', { params: { jobId } })).data;
  },
  async answer(reviewId, outcome, message) {
    return (await apiClient.patch<TeamHumanReview>(`/applications/human-reviews/${reviewId}`, { outcome, message })).data;
  },
};

export const fairnessApi: FairnessApi = isMocked('applications') ? mockFairnessApi : httpFairnessApi;
