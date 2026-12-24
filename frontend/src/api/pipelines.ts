import type { Pipeline, PipelineTrigger, StagePhase } from '../types';
import { apiClient, isMocked } from './client';
import { mockPipelinesApi } from './mock/pipelines';

/** BE-PIPE-01 — étapes d'examen d'abord, puis d'entretien ; au moins une de chaque, 10 en tout. */
export interface PipelineRequest {
  /** `id` d'une étape actuelle pour la garder avec ses candidats ; absent pour une nouvelle étape. */
  stages: { id?: string; name: string; phase: StagePhase; criteria: string[]; interviewers: string[] }[];
  /** `targetStage` : position de l'étape visée dans `stages`, à partir de 0. */
  rules: { trigger: PipelineTrigger; targetStage: number; message?: string | null }[];
}

export interface PipelinesApi {
  /** Pipeline par défaut de l'entreprise du recruteur connecté. */
  companyDefault(): Promise<Pipeline>;
  /** Propriétaires de l'entreprise seulement (403 sinon) ; 409 si une étape supprimée contient des candidats. */
  saveDefault(request: PipelineRequest): Promise<Pipeline>;
  /** Pipeline d'une offre : le sien, sinon celui de l'entreprise, sinon les deux étapes standard. */
  forJob(jobId: string): Promise<Pipeline>;
  /** Tout membre de l'entreprise ; 409 si une étape supprimée contient des candidats. */
  saveForJob(jobId: string, request: PipelineRequest): Promise<Pipeline>;
  /** L'offre suit de nouveau le pipeline de l'entreprise. */
  resetJob(jobId: string): Promise<Pipeline>;
}

// application-service — API_CONTRACTS.md §7.14.
export const httpPipelinesApi: PipelinesApi = {
  async companyDefault() {
    return (await apiClient.get<Pipeline>('/applications/pipelines/default')).data;
  },
  async saveDefault(request) {
    return (await apiClient.put<Pipeline>('/applications/pipelines/default', request)).data;
  },
  async forJob(jobId) {
    return (await apiClient.get<Pipeline>(`/applications/pipelines/jobs/${jobId}`)).data;
  },
  async saveForJob(jobId, request) {
    return (await apiClient.put<Pipeline>(`/applications/pipelines/jobs/${jobId}`, request)).data;
  },
  async resetJob(jobId) {
    return (await apiClient.delete<Pipeline>(`/applications/pipelines/jobs/${jobId}`)).data;
  },
};

export const pipelinesApi: PipelinesApi = isMocked('applications') ? mockPipelinesApi : httpPipelinesApi;
