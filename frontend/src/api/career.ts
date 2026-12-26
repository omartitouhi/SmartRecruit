import { apiClient, isMocked } from './client';
import type { LearningGoal } from './coaching';
import { mockCareerApi } from './mock/career';

/** Métier proche du CV ; `match` : part de ses compétences déjà acquises, 0 à 100. */
export interface CareerTarget {
  title: string;
  offers: number;
  match: number;
}

export interface CareerSkill {
  name: string;
  /** Offres du métier qui la demandent. */
  offers: number;
  priority: LearningGoal['priority'];
  inCv: boolean;
  steps: string[];
  /** Une case par étape. */
  done: boolean[];
}

export interface CareerPath {
  title: string;
  offers: number;
  /** 0 à 100 : demandes couvertes par le CV ou par des étapes toutes faites. */
  readiness: number;
  updatedAt: string;
  skills: CareerSkill[];
}

/** AI-CAREER-01 — parcours du candidat connecté, qu'il est seul à voir. */
export interface CareerApi {
  /** null tant qu'aucun métier n'est choisi. */
  mine(): Promise<CareerPath | null>;
  /** Vide sans CV analysé. */
  targets(): Promise<CareerTarget[]>;
  /** 404 si aucune offre ne correspond ; garde les étapes faites. */
  choose(title: string): Promise<CareerPath>;
  markStep(skill: string, step: number, done: boolean): Promise<CareerPath>;
  remove(): Promise<void>;
}

const URL = '/ai/career-path';

export const httpCareerApi: CareerApi = {
  async mine() {
    return (await apiClient.get<{ path: CareerPath | null }>(URL)).data.path;
  },
  async targets() {
    return (await apiClient.get<CareerTarget[]>(`${URL}/targets`)).data;
  },
  async choose(title) {
    return (await apiClient.put<CareerPath>(URL, { title })).data;
  },
  async markStep(skill, step, done) {
    return (await apiClient.put<CareerPath>(`${URL}/steps`, { skill, step, done })).data;
  },
  async remove() {
    await apiClient.delete(URL);
  },
};

export const careerApi: CareerApi = isMocked('applications') ? mockCareerApi : httpCareerApi;
