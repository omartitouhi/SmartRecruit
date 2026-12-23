import type { CandidateSearchResult } from '../types';
import { apiClient, isMocked } from './client';
import { mockSourcingApi, mockTalentPoolApi } from './mock/talents';

/** Liste du vivier, partagée par les membres de l'entreprise ; `tags` : tous ceux de la liste. */
export interface TalentList {
  id: string;
  name: string;
  candidates: number;
  tags: string[];
}

export interface Talent {
  candidate: CandidateSearchResult;
  tags: string[];
  addedAt: string;
}

/** Vivier de talents (BE-COMP-07). Un candidat qui n'est plus visible des recruteurs en sort aussitôt. */
export interface TalentPoolApi {
  lists(): Promise<TalentList[]>;
  /** 409 au-delà de 50 listes. */
  create(name: string): Promise<TalentList>;
  rename(listId: string, name: string): Promise<void>;
  remove(listId: string): Promise<void>;
  candidates(listId: string): Promise<Talent[]>;
  /** Ajoute le candidat, ou remplace ses tags ; 404 s'il n'est pas dans la CVthèque. */
  put(listId: string, candidateId: string, tags: string[]): Promise<void>;
  removeCandidate(listId: string, candidateId: string): Promise<void>;
}

/** Candidat de la CVthèque classé pour une offre (BE-REC-02). */
export interface RecommendedCandidate {
  candidate: CandidateSearchResult;
  score: number;
  matchedSkills: string[];
  explanation: string;
  /** Déjà invité à postuler à cette offre. */
  invited: boolean;
}

export interface SourcingApi {
  /** 20 au plus, meilleur score d'abord ; 503 si l'IA est indisponible. */
  recommended(jobId: string): Promise<RecommendedCandidate[]>;
  /** Notifie le candidat, une seule fois par offre (409 ensuite). */
  invite(jobId: string, candidateId: string): Promise<void>;
}

const LISTS = '/users/talent-lists';

export const httpTalentPoolApi: TalentPoolApi = {
  async lists() {
    return (await apiClient.get<TalentList[]>(LISTS)).data;
  },
  async create(name) {
    return (await apiClient.post<TalentList>(LISTS, { name })).data;
  },
  async rename(listId, name) {
    await apiClient.patch(`${LISTS}/${listId}`, { name });
  },
  async remove(listId) {
    await apiClient.delete(`${LISTS}/${listId}`);
  },
  async candidates(listId) {
    return (await apiClient.get<Talent[]>(`${LISTS}/${listId}/candidates`)).data;
  },
  async put(listId, candidateId, tags) {
    await apiClient.put(`${LISTS}/${listId}/candidates/${candidateId}`, { tags });
  },
  async removeCandidate(listId, candidateId) {
    await apiClient.delete(`${LISTS}/${listId}/candidates/${candidateId}`);
  },
};

export const httpSourcingApi: SourcingApi = {
  async recommended(jobId) {
    return (await apiClient.get<RecommendedCandidate[]>(`/jobs/${jobId}/recommended-candidates`)).data;
  },
  async invite(jobId, candidateId) {
    await apiClient.put(`/jobs/${jobId}/invitations/${candidateId}`);
  },
};

export const talentPoolApi: TalentPoolApi = isMocked('companies') ? mockTalentPoolApi : httpTalentPoolApi;
export const sourcingApi: SourcingApi = isMocked('jobs') ? mockSourcingApi : httpSourcingApi;
