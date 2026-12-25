import type { BulkMoveResult } from './applications';
import type {
  FirstInterviewAnnouncement, FirstInterviewMode, FirstInterviewSetup, FirstInterviewSummary, MyFirstInterview, TeamFirstInterview,
} from '../types';
import { apiClient, isMocked } from './client';
import { mockFirstInterviewsApi } from './mock/firstInterviews';

export type FirstInterviewSetupRequest = Omit<FirstInterviewSetup, 'jobId' | 'saved'>;

export interface FirstInterviewsApi {
  announcement(jobId: string): Promise<FirstInterviewAnnouncement>;
  setup(jobId: string): Promise<FirstInterviewSetup>;
  saveSetup(jobId: string, setup: FirstInterviewSetupRequest): Promise<FirstInterviewSetup>;
  /** Chaque candidature réussit ou échoue pour son compte ; 409 si l'entretien de l'offre est désactivé. */
  invite(jobId: string, applicationIds: string[]): Promise<{ invited: FirstInterviewSummary[]; failed: BulkMoveResult['failed'] }>;
  ofJob(jobId: string): Promise<FirstInterviewSummary[]>;
  ofApplication(applicationId: string): Promise<TeamFirstInterview>;
  review(applicationId: string, ratings: Record<string, number>, comment: string | null): Promise<TeamFirstInterview>;
  recording(applicationId: string, step: number): Promise<Blob>;

  mine(): Promise<MyFirstInterview[]>;
  my(applicationId: string): Promise<MyFirstInterview>;
  /** `voice` : le candidat accepte aussi l'enregistrement de sa voix. */
  start(applicationId: string, mode: FirstInterviewMode, voice: boolean): Promise<MyFirstInterview>;
  /** `step` : réponses déjà données ; 409 si une autre est arrivée entre-temps. Réponse vide : question passée. */
  answer(applicationId: string, step: number, answer: string, audio: Blob | null): Promise<MyFirstInterview>;
  submitForm(applicationId: string, answers: string[]): Promise<MyFirstInterview>;
  /** Efface aussitôt réponses, enregistrements et notes. */
  withdrawConsent(applicationId: string): Promise<MyFirstInterview>;
}

const BASE = '/applications/ai-interviews';

export const httpFirstInterviewsApi: FirstInterviewsApi = {
  async announcement(jobId) {
    return (await apiClient.get<FirstInterviewAnnouncement>(`${BASE}/jobs/${jobId}/announcement`)).data;
  },
  async setup(jobId) {
    return (await apiClient.get<FirstInterviewSetup>(`${BASE}/jobs/${jobId}/setup`)).data;
  },
  async saveSetup(jobId, setup) {
    return (await apiClient.put<FirstInterviewSetup>(`${BASE}/jobs/${jobId}/setup`, setup)).data;
  },
  async invite(jobId, applicationIds) {
    return (await apiClient.post<{ invited: FirstInterviewSummary[]; failed: BulkMoveResult['failed'] }>(`${BASE}/jobs/${jobId}/invitations`, { applicationIds })).data;
  },
  async ofJob(jobId) {
    return (await apiClient.get<FirstInterviewSummary[]>(`${BASE}/jobs/${jobId}`)).data;
  },
  async ofApplication(applicationId) {
    return (await apiClient.get<TeamFirstInterview>(`${BASE}/${applicationId}`)).data;
  },
  async review(applicationId, ratings, comment) {
    return (await apiClient.put<TeamFirstInterview>(`${BASE}/${applicationId}/review`, { ratings, comment })).data;
  },
  async recording(applicationId, step) {
    return (await apiClient.get<Blob>(`${BASE}/${applicationId}/recordings/${step}`, { responseType: 'blob' })).data;
  },

  async mine() {
    return (await apiClient.get<MyFirstInterview[]>(`${BASE}/me`)).data;
  },
  async my(applicationId) {
    return (await apiClient.get<MyFirstInterview>(`${BASE}/me/${applicationId}`)).data;
  },
  async start(applicationId, mode, voice) {
    return (await apiClient.post<MyFirstInterview>(`${BASE}/me/${applicationId}/start`, { mode, consent: mode === 'AI', voice })).data;
  },
  async answer(applicationId, step, answer, audio) {
    const form = new FormData();
    form.append('step', String(step));
    form.append('answer', answer);
    if (audio) form.append('audio', audio, 'reponse');
    return (await apiClient.post<MyFirstInterview>(`${BASE}/me/${applicationId}/answers`, form)).data;
  },
  async submitForm(applicationId, answers) {
    return (await apiClient.post<MyFirstInterview>(`${BASE}/me/${applicationId}/form`, { answers })).data;
  },
  async withdrawConsent(applicationId) {
    return (await apiClient.delete<MyFirstInterview>(`${BASE}/me/${applicationId}/consent`)).data;
  },
};

export const firstInterviewsApi: FirstInterviewsApi = isMocked('applications') ? mockFirstInterviewsApi : httpFirstInterviewsApi;
