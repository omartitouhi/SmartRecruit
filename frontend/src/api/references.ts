import { apiClient, isMocked } from './client';
import { mockReferencesApi } from './mock/references';

export type ReferenceRelation = 'MANAGER' | 'COLLEAGUE' | 'REPORT' | 'CLIENT';
export type ReferenceCriterion = 'SKILLS' | 'RELIABILITY' | 'TEAMWORK' | 'COMMUNICATION';
export type ReferenceStatus = 'WAITING' | 'ANSWERED' | 'REFUSED' | 'EXPIRED';
export type WorkAgain = 'YES' | 'MAYBE' | 'NO';

export interface RefereeInput {
  name: string;
  email: string;
  relation: ReferenceRelation;
  /** Entreprise où ils ont travaillé ensemble. */
  workedAt: string;
}

export interface ReferenceAnswer {
  /** De 1 à 5 ; un critère que la personne ne peut pas juger est absent. */
  ratings: Partial<Record<ReferenceCriterion, number>>;
  strengths: string | null;
  improvements: string | null;
  workAgain: WorkAgain;
}

/** Vue du candidat : jamais les réponses. */
export interface MyReference extends RefereeInput {
  id: string;
  status: ReferenceStatus;
  sentAt: string;
}

export interface MyReferenceRequest {
  applicationId: string;
  companyName: string;
  wanted: number;
  requestedAt: string;
  references: MyReference[];
}

export interface TeamReference extends MyReference {
  answeredAt: string | null;
  answer: ReferenceAnswer | null;
}

export interface TeamReferences {
  /** null : l'entreprise n'a pas encore demandé de références. */
  wanted: number | null;
  requestedAt: string | null;
  references: TeamReference[];
}

export interface ReferenceForm {
  refereeName: string;
  candidateName: string;
  companyName: string | null;
  jobTitle: string | null;
  relation: ReferenceRelation;
  workedAt: string;
  expiresAt: string;
}

/** BE-REF-01 à 03 — références demandées par l'entreprise, données par le candidat, écrites par d'anciens collègues sans compte. */
export interface ReferencesApi {
  ofApplication(applicationId: string): Promise<TeamReferences>;
  ask(applicationId: string, wanted: number): Promise<TeamReferences>;

  mine(): Promise<MyReferenceRequest[]>;
  /** Le candidat accepte que cette personne soit contactée : l'e-mail part tout de suite. */
  add(applicationId: string, referee: RefereeInput): Promise<MyReference>;
  /** 409 moins de deux jours après le dernier e-mail. */
  remind(applicationId: string, referenceId: string): Promise<MyReference>;
  remove(applicationId: string, referenceId: string): Promise<void>;

  /** Sans compte. 404 : lien inconnu, expiré ou déjà utilisé. */
  form(token: string): Promise<ReferenceForm>;
  answer(token: string, answer: ReferenceAnswer): Promise<void>;
  refuse(token: string): Promise<void>;
}

const of = (applicationId: string) => `/applications/${applicationId}/references`;

export const httpReferencesApi: ReferencesApi = {
  async ofApplication(applicationId) {
    return (await apiClient.get<TeamReferences>(of(applicationId))).data;
  },
  async ask(applicationId, wanted) {
    return (await apiClient.put<TeamReferences>(`${of(applicationId)}/request`, { wanted })).data;
  },
  async mine() {
    return (await apiClient.get<MyReferenceRequest[]>('/applications/references/me')).data;
  },
  async add(applicationId, referee) {
    return (await apiClient.post<MyReference>(of(applicationId), { ...referee, consent: true })).data;
  },
  async remind(applicationId, referenceId) {
    return (await apiClient.post<MyReference>(`${of(applicationId)}/${referenceId}/reminder`)).data;
  },
  async remove(applicationId, referenceId) {
    await apiClient.delete(`${of(applicationId)}/${referenceId}`);
  },
  async form(token) {
    return (await apiClient.post<ReferenceForm>('/applications/references/form', { token })).data;
  },
  async answer(token, answer) {
    await apiClient.post('/applications/references/answer', { token, ...answer });
  },
  async refuse(token) {
    await apiClient.post('/applications/references/refusal', { token });
  },
};

export const referencesApi: ReferencesApi = isMocked('applications') ? mockReferencesApi : httpReferencesApi;
