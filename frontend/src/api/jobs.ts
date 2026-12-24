import type {
  ContractType,
  EducationLevel,
  ExperienceLevel,
  Job,
  JobCategory,
  JobLanguage,
  JobSkill,
  JobStatus,
  PaginatedResponse,
  RecommendedJob,
  RecruitmentStepRequest,
  ScreeningQuestion,
  WorkMode,
} from '../types';
import { apiClient, isMocked } from './client';
import { mockJobsApi } from './mock/jobs';

/** JobResponse enrichi (API_CONTRACTS.md §2). `applicationsCount` n'est renseigné qu'avec `companyId=me`. */
export interface JobSummary extends Job {
  companyName: string | null;
  applicationsCount: number | null;
  /** EXT-SAVED-01 : true/false pour un candidat (offre en favori), null pour les autres rôles. */
  saved: boolean | null;
}

export interface JobSearchParams {
  /** Titre, compétences et description ; avec OpenSearch, malgré les fautes et par synonyme (BE-OPS-15). */
  keyword?: string;
  location?: string;
  /** Au moins une des compétences doit être demandée par l'offre. */
  skills?: string[];
  contractType?: ContractType | '';
  experienceLevel?: ExperienceLevel | '';
  /** UUID d'une entreprise, ou `me` (recruteur : toutes les offres de son entreprise, tous statuts). */
  companyId?: string;
  /** Réservé à l'admin et à `companyId=me`. */
  status?: JobStatus | '';
  workMode?: WorkMode | '';
  /** Salaire mensuel minimum (TND) : une offre sans salaire est exclue. */
  minSalary?: number | '';
  /** BE-JOB-23 : égalité sans casse, cumulables. `benefit` lit les avantages de l'offre, sinon ceux de l'entreprise. */
  category?: JobCategory | '';
  tag?: string;
  language?: string;
  benefit?: string;
  page?: number;
  size?: number;
}

export interface Facet<T extends string = string> {
  value: T;
  count: number;
}

/** BE-OPS-15 : nombre d'offres de la recherche par valeur, sans tenir compte du filtre sur ce champ ; 10 villes au plus. */
export interface JobFacets {
  locations: Facet[];
  contractTypes: Facet<ContractType>[];
  experienceLevels: Facet<ExperienceLevel>[];
}

/** Corps de POST /jobs : l'entreprise est déduite du recruteur, l'offre part PUBLISHED. */
export interface JobCreateRequest {
  title: string;
  /** BE-JOB-17 : le texte en trois sections ; la description est recomposée par le serveur. */
  missions: string;
  profile?: string | null;
  offer?: string | null;
  /** BE-JOB-18 : au moins une compétence obligatoire. */
  requiredSkills: JobSkill[];
  experienceLevel: ExperienceLevel;
  contractType: ContractType;
  location: string;
  /** BE-COMP-13 : site de son entreprise, dont le serveur tire le lieu ; 400 pour celui d'une autre. */
  siteId?: string | null;
  /** EXT-JOB-01, facultatifs à la création — ON_SITE par défaut côté serveur. */
  workMode?: WorkMode;
  /** Salaire brut mensuel en TND, min ≤ max ; null = non communiqué. */
  salaryMin?: number | null;
  salaryMax?: number | null;
  /** `YYYY-MM-DD`, aujourd'hui ou plus tard ; null = pas de date limite. */
  applicationDeadline?: string | null;
  /** 1..100, 1 par défaut. */
  positions?: number;
  /** BE-JOB-20 : 10 langues au plus, chacune avec son niveau minimum. */
  requiredLanguages?: JobLanguage[];
  minEducation?: EducationLevel | null;
  /** BE-JOB-21 : prise de poste `YYYY-MM-DD` ; durée 1..60 mois pour les CDD, stages et alternances seulement. */
  startDate?: string | null;
  durationMonths?: number | null;
  /** BE-JOB-22 : 0 à 6 étapes, dans l'ordre. */
  recruitmentSteps?: RecruitmentStepRequest[];
  /** BE-JOB-23 : domaine et 5 mots-clés au plus (30 caractères chacun). */
  category?: JobCategory | null;
  tags?: string[];
  /** 20 avantages au plus ; liste vide = ceux de l'entreprise. */
  benefits?: string[];
  /** BE-APP-09 : recrutement anonyme, false par défaut. */
  anonymous?: boolean;
  /** BE-JOB-09 : 5 au plus ; `id` absent pour une nouvelle question. */
  screeningQuestions?: ScreeningQuestionRequest[];
  /** BE-JOB-16 : membre de l'entreprise, l'auteur par défaut. */
  contactRecruiterId?: string | null;
  /** BE-JOB-14 : une date à venir garde l'offre en brouillon jusque-là. */
  publishAt?: string | null;
}

export type ScreeningQuestionRequest = Omit<ScreeningQuestion, 'id'> & { id?: string };

export interface JobsApi {
  recommendations(limit?: number): Promise<RecommendedJob[]>;
  search(params: JobSearchParams): Promise<PaginatedResponse<JobSummary>>;
  facets(params: JobSearchParams): Promise<JobFacets>;
  get(jobId: string): Promise<JobSummary>;
  create(request: JobCreateRequest): Promise<Job>;
  /** Merge patch ; 403 autre entreprise, 409 si l'offre est CLOSED ou MODERATED. */
  update(jobId: string, patch: Partial<JobCreateRequest>): Promise<Job>;
  /** DRAFT→PUBLISHED, PUBLISHED→CLOSED, CLOSED→PUBLISHED ; autre transition 400, offre MODERATED 403. */
  updateStatus(jobId: string, status: JobStatus): Promise<Job>;
  /** Copie en brouillon (« (copie) »), sans date limite ; 409 si l'offre est MODERATED. */
  duplicate(jobId: string): Promise<Job>;
  /** BE-JOB-15 : offres en attente de validation ; 403 si l'appelant n'est pas propriétaire. */
  pendingApproval(): Promise<Job[]>;
  /** BE-JOB-15 : publie l'offre, ou la renvoie en brouillon avec un motif. */
  decideApproval(jobId: string, approved: boolean, reason?: string): Promise<Job>;
  /** Supprime un brouillon de son entreprise ; 409 pour une offre déjà publiée (la clôturer). */
  remove(jobId: string): Promise<void>;
  /** Candidat : ajoute l'offre (PUBLISHED) à ses favoris, idempotent ; 404 sinon, 409 au-delà de 200. */
  save(jobId: string): Promise<void>;
  /** Candidat : retire l'offre de ses favoris, idempotent. */
  unsave(jobId: string): Promise<void>;
  /** Candidat : favoris encore PUBLISHED ou CLOSED, plus récemment ajoutés d'abord. */
  saved(): Promise<JobSummary[]>;
  /** BE-JOB-24 : PNG, JPEG ou WebP de 2 Mo au plus ; 400 type refusé ou vide, 413 trop lourd, 403 autre entreprise. */
  uploadCover(jobId: string, file: File): Promise<Job>;
  removeCover(jobId: string): Promise<void>;
  /** Octets de l'image, même visibilité que l'offre ; 404 sans image. */
  getCover(job: Pick<Job, 'id' | 'coverUrl'>): Promise<Blob>;
}

const clean = (params: object) =>
  Object.fromEntries(
    Object.entries(params)
      .map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : v])
      .filter(([, v]) => v !== '' && v !== undefined && v !== null),
  );

// job-service — API_CONTRACTS.md §2.
export const httpJobsApi: JobsApi = {
  async recommendations(limit = 10) {
    return (await apiClient.get<RecommendedJob[]>('/jobs/recommendations', { params: { limit } })).data;
  },
  async search(params) {
    return (await apiClient.get<PaginatedResponse<JobSummary>>('/jobs', { params: clean(params) })).data;
  },
  async facets(params) {
    return (await apiClient.get<JobFacets>('/jobs/facets', { params: clean(params) })).data;
  },
  async get(jobId) {
    return (await apiClient.get<JobSummary>(`/jobs/${jobId}`)).data;
  },
  async create(request) {
    return (await apiClient.post<Job>('/jobs', request)).data;
  },
  async update(jobId, patch) {
    return (await apiClient.patch<Job>(`/jobs/${jobId}`, patch)).data;
  },
  async updateStatus(jobId, status) {
    return (await apiClient.patch<Job>(`/jobs/${jobId}/status`, { status })).data;
  },
  // EXT-JOB-01 / EXT-SAVED-01 — API_CONTRACTS.md §7.1, §7.2.
  async duplicate(jobId) {
    return (await apiClient.post<Job>(`/jobs/${jobId}/duplicate`)).data;
  },
  async pendingApproval() {
    return (await apiClient.get<Job[]>('/jobs/pending-approval')).data;
  },
  async decideApproval(jobId, approved, reason) {
    return (await apiClient.post<Job>(`/jobs/${jobId}/approval`, { approved, reason })).data;
  },
  async remove(jobId) {
    await apiClient.delete(`/jobs/${jobId}`);
  },
  async save(jobId) {
    await apiClient.put(`/jobs/${jobId}/saved`);
  },
  async unsave(jobId) {
    await apiClient.delete(`/jobs/${jobId}/saved`);
  },
  async saved() {
    return (await apiClient.get<JobSummary[]>('/jobs/saved')).data;
  },
  async uploadCover(jobId, file) {
    const form = new FormData();
    form.append('file', file);
    return (await apiClient.put<Job>(`/jobs/${jobId}/cover`, form)).data;
  },
  async removeCover(jobId) {
    await apiClient.delete(`/jobs/${jobId}/cover`);
  },
  // The path is rebuilt from the id: `coverUrl` only gives the version, which busts the cache.
  async getCover({ id, coverUrl }) {
    const v = new URLSearchParams(coverUrl?.split('?')[1]).get('v') ?? undefined;
    return (await apiClient.get<Blob>(`/jobs/${id}/cover`, { params: { v }, responseType: 'blob' })).data;
  },
};

export const jobsApi: JobsApi = isMocked('jobs') ? mockJobsApi : httpJobsApi;
