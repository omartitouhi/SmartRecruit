import { apiClient, isMocked } from './client';
import { mockCoachingApi } from './mock/coaching';

export interface PracticeQuestion {
  category: 'TECHNIQUE' | 'EXPERIENCE' | 'COMPETENCES_MANQUANTES' | 'COMPORTEMENTAL';
  question: string;
  skills: string[];
}

export interface PracticeAnswer {
  question: string;
  skills: string[];
  answer: string;
}

/** Retour de la simulation (AI-INT-02) : jamais transmis au recruteur. */
export interface PracticeFeedback {
  score: number;
  answers: { question: string; score: number; strengths: string[]; improvements: string[] }[];
  engine: string;
}

/** Compétence à acquérir (AI-REC-03), la plus prioritaire d'abord. */
export interface LearningGoal {
  skill: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  reason: string;
  steps: string[];
}

export interface ChatAnswer {
  reply: string;
  answered: boolean;
}

export interface CoachingApi {
  practice(jobId: string): Promise<PracticeQuestion[]>;
  feedback(jobId: string, answers: PracticeAnswer[]): Promise<PracticeFeedback>;
  plan(candidateId: string, jobId: string): Promise<LearningGoal[]>;
  chat(message: string, jobId?: string): Promise<ChatAnswer>;
}

export const httpCoachingApi: CoachingApi = {
  async practice(jobId) {
    return (await apiClient.post<{ questions: PracticeQuestion[] }>('/ai/interview/practice', { jobId })).data.questions;
  },
  async feedback(jobId, answers) {
    return (await apiClient.post<PracticeFeedback>('/ai/interview/practice/feedback', { jobId, answers })).data;
  },
  async plan(candidateId, jobId) {
    return (await apiClient.get<{ goals: LearningGoal[] }>(`/ai/skill-gap/candidates/${candidateId}/jobs/${jobId}/plan`)).data.goals;
  },
  async chat(message, jobId) {
    return (await apiClient.post<ChatAnswer>('/ai/assistant/chat', { message, jobId })).data;
  },
};

export const coachingApi: CoachingApi = isMocked('applications') ? mockCoachingApi : httpCoachingApi;
