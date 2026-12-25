import type { CodeAnswer, CodeLanguage, ContractType, ExperienceLevel, JobAlert, JobTemplate, MyTest, ReviewedExercise, RunningTest, RunOutcome, SkillBadge, TechnicalTest, TestResult } from '../types';
import { apiClient, isMocked } from './client';
import { mockAlertsApi, mockBadgesApi, mockTemplatesApi, mockTestsApi } from './mock/jobExtras';

/** Au moins un critère ; une offre doit tous les respecter (une seule compétence suffit). */
export interface JobAlertRequest {
  name?: string;
  keyword?: string;
  location?: string;
  skills?: string[];
  contractType?: ContractType | null;
  experienceLevel?: ExperienceLevel | null;
}

/** Alertes emploi du candidat (BE-JOB-07) : 409 au-delà de 5. */
export interface AlertsApi {
  list(): Promise<JobAlert[]>;
  create(request: JobAlertRequest): Promise<JobAlert>;
  remove(id: string): Promise<void>;
}

/** Modèles d'offres de l'entreprise (BE-JOB-13). */
export interface TemplatesApi {
  list(): Promise<JobTemplate[]>;
  create(jobId: string, name: string): Promise<JobTemplate>;
  remove(id: string): Promise<void>;
}

/** Test technique d'une offre (BE-JOB-11). */
export interface TestsApi {
  /** null quand l'offre n'a pas de test. */
  get(jobId: string): Promise<TechnicalTest | null>;
  /** 409 dès qu'un candidat l'a commencé, comme `remove`. */
  save(jobId: string, test: TechnicalTest): Promise<TechnicalTest>;
  remove(jobId: string): Promise<void>;
  results(jobId: string): Promise<TestResult[]>;
  /** Candidat : les tests de ces offres ; une offre sans test est absente. */
  mine(jobIds: string[]): Promise<MyTest[]>;
  /** Lance le chronomètre, ou reprend le test en cours ; 403 sans candidature, 409 une fois passé. */
  start(jobId: string): Promise<RunningTest>;
  /** `answers` : index de la réponse par id de question ; 409 après le temps imparti. Avec du code, la note arrive plus tard. */
  submit(jobId: string, answers: Record<string, number>, code?: CodeAnswer[]): Promise<MyTest>;
  /** Candidat : lance son code sur les exemples visibles, ou sur sa propre entrée (BE-CODE-02). */
  run(jobId: string, answer: CodeAnswer, input?: string): Promise<RunOutcome[]>;
  /** Entreprise : lance sa solution, une fois par entrée. */
  tryOut(language: CodeLanguage, code: string, inputs: string[]): Promise<RunOutcome[]>;
  /** Entreprise : code rendu par un candidat et résultat de chaque cas caché. */
  submissions(jobId: string, candidateId: string): Promise<ReviewedExercise[]>;
}

export const httpAlertsApi: AlertsApi = {
  async list() {
    return (await apiClient.get<JobAlert[]>('/jobs/alerts')).data;
  },
  async create(request) {
    return (await apiClient.post<JobAlert>('/jobs/alerts', request)).data;
  },
  async remove(id) {
    await apiClient.delete(`/jobs/alerts/${id}`);
  },
};

export const httpTemplatesApi: TemplatesApi = {
  async list() {
    return (await apiClient.get<JobTemplate[]>('/jobs/templates')).data;
  },
  async create(jobId, name) {
    return (await apiClient.post<JobTemplate>(`/jobs/${jobId}/template`, { name })).data;
  },
  async remove(id) {
    await apiClient.delete(`/jobs/templates/${id}`);
  },
};

/** Des programmes qui atteignent tous la limite de temps, quelques-uns à la fois. */
const RUN_TIMEOUT_MS = 120_000;

export const httpTestsApi: TestsApi = {
  async get(jobId) {
    const response = await apiClient.get<TechnicalTest>(`/jobs/${jobId}/test`, { validateStatus: (s) => s === 404 || (s >= 200 && s < 300) });
    return response.status === 404 ? null : response.data;
  },
  async save(jobId, test) {
    return (await apiClient.put<TechnicalTest>(`/jobs/${jobId}/test`, test)).data;
  },
  async remove(jobId) {
    await apiClient.delete(`/jobs/${jobId}/test`);
  },
  async results(jobId) {
    return (await apiClient.get<TestResult[]>(`/jobs/${jobId}/test/results`)).data;
  },
  async mine(jobIds) {
    if (!jobIds.length) return [];
    return (await apiClient.get<MyTest[]>('/jobs/tests/me', { params: { jobIds: jobIds.slice(0, 100).join(',') } })).data;
  },
  async start(jobId) {
    return (await apiClient.post<RunningTest>(`/jobs/${jobId}/test/start`)).data;
  },
  async submit(jobId, answers, code) {
    return (await apiClient.post<MyTest>(`/jobs/${jobId}/test/submit`, { answers, code })).data;
  },
  async run(jobId, answer, input) {
    return (await apiClient.post<RunOutcome[]>(`/jobs/${jobId}/test/run`, { answer, input }, { timeout: RUN_TIMEOUT_MS })).data;
  },
  async tryOut(language, code, inputs) {
    return (await apiClient.post<RunOutcome[]>('/jobs/tests/try', { language, code, inputs }, { timeout: RUN_TIMEOUT_MS })).data;
  },
  async submissions(jobId, candidateId) {
    return (await apiClient.get<ReviewedExercise[]>(`/jobs/${jobId}/test/results/${candidateId}`)).data;
  },
};

export interface BadgesApi {
  /** Ceux du candidat connecté sans `candidateId`. */
  list(candidateId?: string): Promise<SkillBadge[]>;
}

export const httpBadgesApi: BadgesApi = {
  async list(candidateId) {
    return (await apiClient.get<SkillBadge[]>(candidateId ? `/jobs/badges/candidates/${candidateId}` : '/jobs/badges/me')).data;
  },
};

const mocked = isMocked('jobs');
export const badgesApi: BadgesApi = mocked ? mockBadgesApi : httpBadgesApi;
export const alertsApi: AlertsApi = mocked ? mockAlertsApi : httpAlertsApi;
export const templatesApi: TemplatesApi = mocked ? mockTemplatesApi : httpTemplatesApi;
export const testsApi: TestsApi = mocked ? mockTestsApi : httpTestsApi;
