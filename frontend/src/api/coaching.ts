import { apiClient, isMocked } from './client';
import { mockCoachingApi } from './mock/coaching';

export type PracticeType = 'MIXED' | 'HR' | 'TECHNICAL';
export type PracticeDifficulty = 'EASY' | 'STANDARD' | 'HARD';

/** Choix du candidat avant de commencer (AI-INT-04). */
export interface PracticeOptions {
  type: PracticeType;
  difficulty: PracticeDifficulty;
}

export interface PracticeQuestion {
  category: 'TECHNIQUE' | 'EXPERIENCE' | 'COMPETENCES_MANQUANTES' | 'COMPORTEMENTAL';
  question: string;
  skills: string[];
}

export interface PracticeAnswer {
  question: string;
  skills: string[];
  answer: string;
  /** Une relance est jugée sur la précision qu'elle apporte. */
  followUp: boolean;
}

/** Retour de la simulation (AI-INT-02) : jamais transmis au recruteur. */
export interface PracticeFeedback {
  score: number;
  answers: { question: string; score: number; strengths: string[]; improvements: string[] }[];
  engine: string;
}

/** Ce qui est installé sur la plateforme (AI-INT-03). */
export interface VideoPracticeStatus {
  /** Le modèle de vision joue le recruteur ; sinon, le retour et les questions viennent des règles. */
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
  presence: Presence | null;
  engine: string;
}

/** Question choisie d'après toutes les réponses données : une relance, ou le sujet suivant. */
export interface NextQuestion extends PracticeQuestion {
  followUp: boolean;
}

/** Une question posée, la réponse et le retour reçu. */
export interface PracticeExchange extends NextQuestion {
  answer: string;
  score: number;
  strengths: string[];
  improvements: string[];
  /** Durée parlée ; null pour une réponse écrite. */
  seconds: number | null;
  presence: Presence | null;
}

export type PracticeCriterion = 'RELEVANCE' | 'EXAMPLE' | 'RESULT' | 'OWNERSHIP' | 'SKILLS' | 'DEVELOPMENT';

export interface PracticeSession extends PracticeOptions {
  jobId: string;
  /** `jobId` est une offre d'un autre site, suivie par le candidat (AI-TRACK-02). */
  external?: boolean;
  mode: 'VIDEO' | 'WRITTEN';
  exchanges: PracticeExchange[];
}

/** Bilan d'une simulation (AI-INT-04), visible par le candidat seulement. `previous*` : dernier bilan de même type et difficulté. */
export interface PracticeReport extends PracticeSession {
  /** null tant que le candidat ne l'a pas enregistré. */
  id: string | null;
  jobTitle: string | null;
  createdAt: string;
  score: number;
  previousScore: number | null;
  criteria: { criterion: PracticeCriterion; met: number; total: number; previousMet: number | null; previousTotal: number | null }[];
  /** À corriger d'abord ; `exchange` : rang de la question à refaire. */
  priorities: { criterion: PracticeCriterion; exchange: number; recurring: boolean }[];
  skillsToReview: string[];
}

export interface PracticeReportSummary extends PracticeOptions {
  id: string;
  jobId: string;
  external?: boolean;
  jobTitle: string | null;
  mode: PracticeSession['mode'];
  score: number;
  createdAt: string;
  mainPriority: PracticeCriterion | null;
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

/** `external` : voir {@link PracticeSession}. */
export interface CoachingApi {
  /** Programme prévu : seule la première question est posée telle quelle, les suivantes viennent de `nextQuestion`. */
  practice(jobId: string, options: PracticeOptions, external?: boolean): Promise<PracticeQuestion[]>;
  /** null : l'entretien est fini. */
  nextQuestion(jobId: string, options: PracticeOptions, exchanges: (NextQuestion & { answer: string })[], external?: boolean): Promise<NextQuestion | null>;
  /** `save` : le candidat garde ce bilan pour suivre ses progrès. */
  practiceReport(session: PracticeSession, save: boolean): Promise<PracticeReport>;
  /** Du plus récent au plus ancien. */
  savedReports(): Promise<PracticeReportSummary[]>;
  savedReport(id: string): Promise<PracticeReport>;
  deleteReport(id: string): Promise<void>;
  feedback(jobId: string, answers: PracticeAnswer[], external?: boolean): Promise<PracticeFeedback>;
  videoStatus(): Promise<VideoPracticeStatus>;
  /** `wav` : PCM 16 bits mono 16 kHz, 3 minutes au plus. */
  transcribe(wav: Blob): Promise<{ text: string; durationSeconds: number }>;
  /** `frame` : JPEG en base64, sans préfixe. */
  videoAnswer(jobId: string, answer: PracticeAnswer & { frame: string | null }, external?: boolean): Promise<VideoAnswerFeedback>;
  plan(candidateId: string, jobId: string): Promise<LearningGoal[]>;
  chat(message: string, jobId?: string): Promise<ChatAnswer>;
}

export const httpCoachingApi: CoachingApi = {
  async practice(jobId, options, external) {
    return (await apiClient.post<{ questions: PracticeQuestion[] }>('/ai/interview/practice', { jobId, external, ...options })).data.questions;
  },
  async nextQuestion(jobId, options, exchanges, external) {
    const sent = exchanges.map(({ category, question, skills, followUp, answer }) => ({ category, question, skills, followUp, answer }));
    const { data } = await apiClient.post<{ question: NextQuestion | null }>('/ai/interview/practice/next', { jobId, external, ...options, exchanges: sent });
    return data.question;
  },
  async practiceReport(session, save) {
    return (await apiClient.post<PracticeReport>('/ai/interview/practice/reports', { ...session, save })).data;
  },
  async savedReports() {
    return (await apiClient.get<PracticeReportSummary[]>('/ai/interview/practice/reports')).data;
  },
  async savedReport(id) {
    return (await apiClient.get<PracticeReport>(`/ai/interview/practice/reports/${id}`)).data;
  },
  async deleteReport(id) {
    await apiClient.delete(`/ai/interview/practice/reports/${id}`);
  },
  async feedback(jobId, answers, external) {
    return (await apiClient.post<PracticeFeedback>('/ai/interview/practice/feedback', { jobId, external, answers })).data;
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
  async videoAnswer(jobId, answer, external) {
    return (await apiClient.post<VideoAnswerFeedback>('/ai/interview/practice/video/answer', { jobId, external, ...answer })).data;
  },
  async plan(candidateId, jobId) {
    return (await apiClient.get<{ goals: LearningGoal[] }>(`/ai/skill-gap/candidates/${candidateId}/jobs/${jobId}/plan`)).data.goals;
  },
  async chat(message, jobId) {
    return (await apiClient.post<ChatAnswer>('/ai/assistant/chat', { message, jobId })).data;
  },
};

export const coachingApi: CoachingApi = isMocked('applications') ? mockCoachingApi : httpCoachingApi;
