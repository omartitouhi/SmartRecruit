import type { FaqArticle, PaginatedResponse, ReportedJob, ReportReason, SupportRequest, SupportStatus } from '../types';
import { apiClient, isMocked } from './client';
import { mockSupportApi } from './mock/support';

export interface SupportApi {
  /** BE-SUP-01 : articles contenant tous les mots cherchés. */
  faq(query?: string): Promise<FaqArticle[]>;
  /** ADMIN. */
  saveArticle(article: { id?: string; question: string; answer: string }): Promise<FaqArticle>;
  /** ADMIN. */
  removeArticle(id: string): Promise<void>;
  send(subject: string, message: string): Promise<SupportRequest>;
  mine(): Promise<SupportRequest[]>;
  /** ADMIN, plus récentes d'abord. */
  requests(status?: SupportStatus | '', page?: number): Promise<PaginatedResponse<SupportRequest>>;
  /** ADMIN ; sans réponse, seule l'étape change. */
  handle(id: string, status: SupportStatus, reply: string): Promise<SupportRequest>;
  /** BE-ADMIN-04 — candidat ; 409 si l'offre est déjà signalée par ce compte. */
  reportJob(jobId: string, reason: ReportReason, comment: string): Promise<void>;
  /** ADMIN : les offres les plus signalées d'abord. */
  reportedJobs(): Promise<ReportedJob[]>;
  /** ADMIN : clôt les signalements sans retirer l'offre. */
  dismissReports(jobId: string): Promise<void>;
}

export const httpSupportApi: SupportApi = {
  async faq(q) {
    return (await apiClient.get<FaqArticle[]>('/support/faq', { params: q ? { q } : {} })).data;
  },
  async saveArticle({ id, ...body }) {
    return id
      ? (await apiClient.put<FaqArticle>(`/support/faq/${id}`, body)).data
      : (await apiClient.post<FaqArticle>('/support/faq', body)).data;
  },
  async removeArticle(id) {
    await apiClient.delete(`/support/faq/${id}`);
  },
  async send(subject, message) {
    return (await apiClient.post<SupportRequest>('/support/requests', { subject, message })).data;
  },
  async mine() {
    return (await apiClient.get<SupportRequest[]>('/support/requests/me')).data;
  },
  async requests(status, page = 0) {
    return (await apiClient.get<PaginatedResponse<SupportRequest>>('/support/requests', { params: { ...(status && { status }), page } })).data;
  },
  async handle(id, status, reply) {
    return (await apiClient.patch<SupportRequest>(`/support/requests/${id}`, { status, reply })).data;
  },
  async reportJob(jobId, reason, comment) {
    await apiClient.post(`/jobs/${jobId}/reports`, { reason, comment });
  },
  async reportedJobs() {
    return (await apiClient.get<ReportedJob[]>('/dashboard/admin/jobs/reports')).data;
  },
  async dismissReports(jobId) {
    await apiClient.post(`/dashboard/admin/jobs/${jobId}/reports/dismissal`);
  },
};

export const supportApi: SupportApi = isMocked('dashboard') ? mockSupportApi : httpSupportApi;
