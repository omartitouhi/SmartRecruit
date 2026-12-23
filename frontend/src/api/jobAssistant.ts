import type { ContractType, ExperienceLevel, Job } from '../types';
import { apiClient, isMocked } from './client';
import { mockJobAssistantApi } from './mock/jobAssistant';

export interface DraftRequest {
  title: string;
  skills: string[];
  experienceLevel: ExperienceLevel;
  contractType: ContractType;
  location?: string | null;
}

/** Brouillon d'offre (AI-JOB-02), à relire : rien n'est publié. */
export interface JobDraft {
  missions: string;
  profile: string;
  skills: string[];
  engine: string;
}

/** Passage à risque (AI-JOB-03) ; `start` et `end` sont des positions dans le texte envoyé. */
export interface BiasFinding {
  category: 'AGE' | 'GENDER' | 'ORIGIN' | 'FAMILY' | 'HEALTH' | 'APPEARANCE';
  excerpt: string;
  start: number;
  end: number;
  suggestion: string;
}

/** Score de 0 à 100 et améliorations, la plus utile d'abord (AI-JOB-04). */
export interface Attractiveness {
  score: number;
  suggestions: { field: string; message: string; gain: number }[];
}

export interface SalaryRequest {
  skills: string[];
  city?: string | null;
  experienceLevel: ExperienceLevel;
}

/** Salaire brut mensuel en TND (AI-JOB-05) ; montants null sous 5 offres comparables. */
export interface SalaryEstimate {
  sufficient: boolean;
  offersUsed: number;
  low: number | null;
  median: number | null;
  high: number | null;
  /** Faux : les offres viennent de toutes les villes. */
  sameCity: boolean;
}

export type RatedJob = Pick<
  Job,
  'title' | 'description' | 'missions' | 'profile' | 'offer' | 'requiredSkills' | 'salaryMin' | 'salaryMax' | 'workMode' | 'benefits' | 'recruitmentSteps'
>;

export interface JobAssistantApi {
  draft(request: DraftRequest): Promise<JobDraft>;
  bias(text: string): Promise<BiasFinding[]>;
  attractiveness(job: RatedJob): Promise<Attractiveness>;
  estimateSalary(request: SalaryRequest): Promise<SalaryEstimate>;
}

// ai-service : rédaction réservée aux recruteurs, estimation ouverte aux candidats.
export const httpJobAssistantApi: JobAssistantApi = {
  async draft(request) {
    return (await apiClient.post<JobDraft>('/ai/job-analysis/draft', request)).data;
  },
  async bias(text) {
    return (await apiClient.post<{ findings: BiasFinding[] }>('/ai/job-analysis/bias', { text })).data.findings;
  },
  async attractiveness(job) {
    const body = {
      title: job.title,
      missions: job.missions || job.description,
      profile: job.profile,
      offer: job.offer,
      skillsCount: job.requiredSkills.length,
      mandatorySkillsCount: job.requiredSkills.filter((s) => s.mandatory).length,
      salaryMin: job.salaryMin,
      salaryMax: job.salaryMax,
      workMode: job.workMode,
      benefitsCount: job.benefits?.length ?? 0,
      recruitmentStepsCount: job.recruitmentSteps?.length ?? 0,
    };
    return (await apiClient.post<Attractiveness>('/ai/job-analysis/attractiveness', body)).data;
  },
  async estimateSalary(request) {
    return (await apiClient.post<SalaryEstimate>('/ai/salary/estimate', request)).data;
  },
};

export const jobAssistantApi: JobAssistantApi = isMocked('jobs') ? mockJobAssistantApi : httpJobAssistantApi;
