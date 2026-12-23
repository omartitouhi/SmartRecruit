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

/** Ce qui est installé sur la plateforme (AI-INT-03). */
export interface VideoPracticeStatus {
  /** Le modèle de vision joue le recruteur ; sinon, le retour vient des règles et sans relance. */
  interviewer: boolean;
  /** Les réponses orales sont transcrites ; sinon, le candidat les écrit. */
  speech: boolean;
}

/** Cadrage vu sur une image de la webcam : corrigeable, et jamais compté dans la note. */
export interface Presence {
  faceVisible: boolean;
  centered: boolean;
  lookingAtCamera: boolean;
  lighting: 'GOOD' | 'DARK' | 'BACKLIT';
  tidyBackground: boolean;
}

export interface VideoAnswerFeedback {
  question: string;
  score: number;
  strengths: string[];
  improvements: string[];
  followUp: string | null;
  presence: Presence | null;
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
  videoStatus(): Promise<VideoPracticeStatus>;
  /** `wav` : PCM 16 bits mono 16 kHz, 3 minutes au plus. */
  transcribe(wav: Blob): Promise<{ text: string; durationSeconds: number }>;
  /** `frame` : JPEG en base64, sans préfixe. */
  videoAnswer(jobId: string, answer: PracticeAnswer & { frame: string | null; followUpAllowed: boolean }): Promise<VideoAnswerFeedback>;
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
  async videoStatus() {
    return (await apiClient.get<VideoPracticeStatus>('/ai/interview/practice/video/status')).data;
  },
  async transcribe(wav) {
    const { data } = await apiClient.post<{ text: string; durationSeconds: number }>('/ai/interview/practice/video/transcribe', wav, {
      headers: { 'Content-Type': 'audio/wav' },
    });
    return data;
  },
  async videoAnswer(jobId, answer) {
    return (await apiClient.post<VideoAnswerFeedback>('/ai/interview/practice/video/answer', { jobId, ...answer })).data;
  },
  async plan(candidateId, jobId) {
    return (await apiClient.get<{ goals: LearningGoal[] }>(`/ai/skill-gap/candidates/${candidateId}/jobs/${jobId}/plan`)).data.goals;
  },
  async chat(message, jobId) {
    return (await apiClient.post<ChatAnswer>('/ai/assistant/chat', { message, jobId })).data;
  },
};

export const coachingApi: CoachingApi = isMocked('applications') ? mockCoachingApi : httpCoachingApi;
