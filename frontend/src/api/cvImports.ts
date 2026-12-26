import type { CVParsingResult } from '../types';
import { apiClient, isMocked } from './client';
import { mockCvImportsApi } from './mock/cvImports';

export interface ImportedContact {
  fullName: string;
  email: string | null;
  phone: string | null;
}

export interface ImportedProfile extends ImportedContact {
  id: string;
  fileName: string;
  importedAt: string;
  /** Dernier poste du CV. */
  headline: string | null;
  /** Un autre CV importé porte le même nom. */
  sameName: boolean;
  cv: CVParsingResult;
  /** Pour l'offre demandée ; null sans offre ou si rien n'est comparable. */
  score: number | null;
  matchedSkills: string[];
  missingSkills: string[];
}

/** UPDATED : même adresse e-mail, le nouveau CV remplace l'ancien ; DUPLICATE : même fichier, rien ne change. */
export type ImportOutcome = 'CREATED' | 'UPDATED' | 'DUPLICATE';

export interface ImportResult {
  outcome: ImportOutcome;
  profile: ImportedProfile;
}

/** AI-IMPORT-01 — CV reçus par l'entreprise, sans compte sur la plateforme ; partagés par l'équipe. */
export interface CvImportsApi {
  /** Avec une offre : les plus proches d'abord. */
  list(jobId?: string): Promise<ImportedProfile[]>;
  /** 422 : fichier illisible, avec le motif ; 409 : 2 000 CV importés. */
  upload(file: File): Promise<ImportResult>;
  correct(id: string, contact: ImportedContact): Promise<ImportedProfile>;
  remove(id: string): Promise<void>;
}

const URL = '/ai/cv-imports';

export const httpCvImportsApi: CvImportsApi = {
  async list(jobId) {
    return (await apiClient.get<ImportedProfile[]>(URL, { params: { jobId } })).data;
  },
  async upload(file) {
    const form = new FormData();
    form.append('file', file);
    return (await apiClient.post<ImportResult>(URL, form)).data;
  },
  async correct(id, contact) {
    return (await apiClient.put<ImportedProfile>(`${URL}/${id}`, contact)).data;
  },
  async remove(id) {
    await apiClient.delete(`${URL}/${id}`);
  },
};

export const cvImportsApi: CvImportsApi = isMocked('applications') ? mockCvImportsApi : httpCvImportsApi;
