import type { RecruiterProfile } from '../types';
import { apiClient, isMocked } from './client';
import { mockRecruitersApi } from './mock/recruiters';

/** Corps de PUT /users/recruiters/me (BE-COMP-08) : un champ facultatif vide est effacé. */
export interface RecruiterProfileRequest {
  firstName: string;
  lastName: string;
  /** URL http(s) publique de la photo, comme le logo de l'entreprise. */
  photoUrl: string | null;
  jobTitle: string | null;
  phone: string | null;
  linkedinUrl: string | null;
  bio: string | null;
}

export interface RecruitersApi {
  /** 404 tant que le recruteur n'a pas créé son profil. */
  getMyProfile(): Promise<RecruiterProfile>;
  saveMyProfile(request: RecruiterProfileRequest): Promise<RecruiterProfile>;
  /** Profil public d'un recruteur ; le téléphone est masqué (null) pour un candidat. 404 sans profil. */
  get(recruiterId: string): Promise<RecruiterProfile>;
}

// user-service — RecruiterProfileController (API_CONTRACTS.md §1).
export const httpRecruitersApi: RecruitersApi = {
  async getMyProfile() {
    return (await apiClient.get<RecruiterProfile>('/users/recruiters/me')).data;
  },
  async saveMyProfile(request) {
    return (await apiClient.put<RecruiterProfile>('/users/recruiters/me', request)).data;
  },
  async get(recruiterId) {
    return (await apiClient.get<RecruiterProfile>(`/users/recruiters/${recruiterId}`)).data;
  },
};

// Same user-service area as companies: simulated together with the « companies » mock module.
export const recruitersApi: RecruitersApi = isMocked('companies') ? mockRecruitersApi : httpRecruitersApi;

export const recruiterName = (profile: Pick<RecruiterProfile, 'firstName' | 'lastName'>) =>
  `${profile.firstName} ${profile.lastName}`;
