import type {
  CandidateLanguage,
  CandidatePreferences,
  CandidateProfile,
  CandidateProfileVisibility,
  CandidateSearchResult,
  CandidateSkill,
  CandidateView,
  Certification,
  CVParsingResult,
  DeletedCandidate,
  Education,
  Experience,
  PaginatedResponse,
  SkillLevel,
} from '../types';
import { filenameFromDisposition } from '../lib/download';
import { apiClient, isMocked } from './client';
import { mockCandidatesApi } from './mock/candidates';

/** Corps de PUT /users/candidates/me — cvUrl et cvParsedAt sont gérés par l'upload et l'IA. */
export interface CandidateProfileRequest {
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  location: string | null;
  /** user-service accepte aussi de simples chaînes (niveau vide), format d'avant BE-USER-10. */
  skills: CandidateSkill[];
  experiences: Experience[];
  education: Education[];
  languages: CandidateLanguage[];
  headline: string | null;
  about: string | null;
  certifications: Certification[];
  softSkills: string[];
  interests: string[];
}

/** PDF, Word et photo (BE-CV-03). */
export const CV_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
];

/** Filtres de la CVthèque, cumulés : toutes les compétences, chacune au niveau minimum. */
export interface CandidateSearchParams {
  /** Description libre (AI-SEARCH-01), 2 à 300 caractères : les profils les plus proches d'abord. */
  q?: string;
  skills?: string[];
  minLevel?: SkillLevel | '';
  location?: string;
  page?: number;
  size?: number;
}

export const CV_MAX_BYTES = 5 * 1024 * 1024;

/** Archive JSON de l'export RGPD (BE-USER-05) : une section dont le service est indisponible vaut `{ unavailable: true }`. */
export interface PersonalDataExport {
  file: Blob;
  filename: string;
}

/** Nom par défaut de l'archive : `smartrecruit-export-AAAA-MM-JJ.json` (date UTC). */
export const exportFilename = (date = new Date()) => `smartrecruit-export-${date.toISOString().slice(0, 10)}.json`;

export interface CandidatesApi {
  /** 404 tant que le candidat n'a pas créé son profil. */
  getMyProfile(): Promise<CandidateProfile>;
  saveMyProfile(request: CandidateProfileRequest): Promise<CandidateProfile>;
  /** Remplace « Ce que je recherche » et la disponibilité (BE-USER-13) ; 404 tant que le profil n'existe pas. */
  savePreferences(preferences: CandidatePreferences): Promise<CandidateProfile>;
  /** Champs visibles des recruteurs (BE-USER-15) ; 404 tant que le profil n'existe pas. */
  saveVisibility(visibility: CandidateProfileVisibility): Promise<CandidateProfile>;
  /** JPG ou PNG de 2 Mo au plus (BE-USER-09), redimensionnée par user-service. */
  uploadPhoto(file: File): Promise<CandidateProfile>;
  deletePhoto(): Promise<void>;
  /** Image de `photoUrl`, lue avec le jeton. */
  getPhoto(photoUrl: string): Promise<Blob>;
  /** `onProgress` reçoit un pourcentage (0-100) pendant l'envoi. L'upload remet cvAnalysisStatus à PENDING. */
  uploadCv(file: File, onProgress?: (percent: number) => void): Promise<CandidateProfile>;
  /** Données extraites du dernier CV analysé, à valider ; 404 sans CV analysé, 503 si l'IA est indisponible. */
  cvSuggestions(): Promise<CVParsingResult>;
  downloadCv(candidateId: string): Promise<Blob>;
  deleteMyAccount(): Promise<void>;
  /** Droit d'accès et de portabilité (BE-USER-05) : archive JSON de toutes les données du candidat. */
  exportMyData(): Promise<PersonalDataExport>;
  /** Recruteur : candidats trouvables (BE-USER-06), derniers mis à jour d'abord. */
  search(params: CandidateSearchParams): Promise<PaginatedResponse<CandidateSearchResult>>;
  /** Vue recruteur / admin d'un candidat. */
  getCandidate(candidateId: string): Promise<CandidateView>;
}

// user-service — CandidateProfileController, CandidateCvController, CandidateDirectoryController.
export const httpCandidatesApi: CandidatesApi = {
  async getMyProfile() {
    return (await apiClient.get<CandidateProfile>('/users/candidates/me')).data;
  },
  async saveMyProfile(request) {
    return (await apiClient.put<CandidateProfile>('/users/candidates/me', request)).data;
  },
  async savePreferences(preferences) {
    return (await apiClient.put<CandidateProfile>('/users/candidates/me/preferences', preferences)).data;
  },
  async saveVisibility(visibility) {
    return (await apiClient.put<CandidateProfile>('/users/candidates/me/visibility', visibility)).data;
  },
  async uploadPhoto(file) {
    const form = new FormData();
    form.append('file', file);
    return (await apiClient.put<CandidateProfile>('/users/candidates/me/photo', form)).data;
  },
  async deletePhoto() {
    await apiClient.delete('/users/candidates/me/photo');
  },
  async getPhoto(photoUrl) {
    const path = photoUrl.replace(/^\/api\/v1/, '');
    return (await apiClient.get<Blob>(path, { responseType: 'blob' })).data;
  },
  async uploadCv(file, onProgress) {
    const form = new FormData();
    form.append('file', file);
    return (
      await apiClient.post<CandidateProfile>('/users/candidates/me/cv', form, {
        onUploadProgress: (e) => e.total && onProgress?.(Math.round((e.loaded / e.total) * 100)),
      })
    ).data;
  },
  async cvSuggestions() {
    return (await apiClient.get<CVParsingResult>('/users/candidates/me/cv-suggestions')).data;
  },
  async downloadCv(candidateId) {
    return (await apiClient.get<Blob>(`/users/candidates/${candidateId}/cv`, { responseType: 'blob' })).data;
  },
  async deleteMyAccount() {
    await apiClient.delete('/users/candidates/me', { params: { confirm: true } });
  },
  async exportMyData() {
    const response = await apiClient.get<Blob>('/users/candidates/me/export', { responseType: 'blob' });
    const header = response.headers?.['content-disposition'] as string | undefined;
    return { file: response.data, filename: filenameFromDisposition(header) ?? exportFilename() };
  },
  async search({ q, skills = [], minLevel, location, page, size }) {
    const params = { q: q || undefined, skills: skills.join(',') || undefined, minLevel: minLevel || undefined, location: location || undefined, page, size };
    return (await apiClient.get<PaginatedResponse<CandidateSearchResult>>('/users/candidates/search', { params })).data;
  },
  async getCandidate(candidateId) {
    return (await apiClient.get<CandidateView>(`/users/candidates/${candidateId}`)).data;
  },
};

export const candidatesApi: CandidatesApi = isMocked('candidates') ? mockCandidatesApi : httpCandidatesApi;

/** Badge « Disponible » côté recruteur : seulement pour un candidat qui cherche activement. */
export const isAvailable = (candidate: CandidateView | null | undefined) =>
  Boolean(candidate && !candidate.deleted && candidate.preferences?.availability === 'ACTIVE');

/** Nom et photo : un profil, un résultat de la CVthèque ou un compte supprimé. */
export type CandidateIdentity = Pick<CandidateProfile, 'firstName' | 'lastName' | 'photoUrl' | 'deleted' | 'anonymous'> | DeletedCandidate;

export function fullName(candidate: CandidateIdentity) {
  if (!candidate.deleted && candidate.anonymous) return 'Candidat anonyme';
  return candidate.deleted ? 'Compte supprimé' : `${candidate.firstName} ${candidate.lastName}`;
}
