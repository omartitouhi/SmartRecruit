// Contrats inter-services critiques — DATA_MODEL.md §4. Ce sont les réponses de
// ai-service, consommées telles quelles par le frontend (via application-service
// pour MatchScore, directement pour les autres).

import type { ContractType, ExperienceLevel } from './enums';

export interface MatchCriterion {
  label: string;
  weight: number;
  contribution: number;
  explanation: string;
}

/** Réponse de POST /api/v1/ai/matching/score — porte l'explicabilité du score (slide 7). */
export interface MatchScore {
  score: number;
  criteria: MatchCriterion[];
  /**
   * AI-MATCH-05 — présents seulement quand une compétence obligatoire de l'offre manque :
   * le score est alors plafonné à `cappedAt` (49) ; `uncappedScore` est le score avant plafond.
   */
  uncappedScore?: number;
  cappedAt?: number;
  missingMandatorySkills?: string[];
  /** BE-FAIR-01 — ce qui a calculé le score (`model` : seulement avec `llm`) ; absents des scores plus anciens. */
  engine?: 'rules' | 'llm';
  model?: string;
  computedAt?: string;
}

export interface ParsedExperience {
  title: string;
  company: string;
  startDate: string;
  endDate: string | null;
  description: string;
}

export interface ParsedEducation {
  degree: string;
  institution: string;
  year: number;
}

/** Réponse de POST /api/v1/ai/cv-parsing/parse */
export interface CVParsingResult {
  skills: string[];
  experiences: ParsedExperience[];
  education: ParsedEducation[];
  languages: string[];
}

/** Réponse de POST /api/v1/ai/job-analysis/analyze */
export interface JobAnalysisResult {
  requiredSkills: string[];
  experienceLevel: ExperienceLevel;
  seniority: ExperienceLevel;
}

/** Réponse de GET /api/v1/ai/skill-gap/candidates/{id}/jobs/{jobId} */
export interface SkillGapResult {
  missingSkills: string[];
}

export type InterviewQuestionCategory = 'TECHNIQUE' | 'EXPERIENCE' | 'COMPETENCES_MANQUANTES' | 'COMPORTEMENTAL';

export interface InterviewQuestion {
  category: InterviewQuestionCategory;
  question: string;
  /** Compétences de l'offre visées (toujours renseigné pour COMPETENCES_MANQUANTES). */
  skills: string[];
  /** Ce que la réponse permet d'évaluer. */
  purpose: string;
}

/** Réponse de POST /api/v1/ai/interview/questions — DATA_MODEL.md §4.9 (AI-INT-01) */
export interface ApplicationSummary {
  profile: string;
  strengths: string;
  concerns: string;
  engine: string;
}

export interface InterviewQuestionsResult {
  /** 8 à 10 questions, triées par catégorie. */
  questions: InterviewQuestion[];
  missingSkills: string[];
  engine: 'rules' | 'llm';
}

/** Réponse de POST /api/v1/auth/login et /api/v1/auth/refresh — DATA_MODEL.md §4.5 */
export interface TokenResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  /** Durée de vie de l'accessToken, en secondes. */
  expiresIn: number;
}

/** Élément de GET /api/v1/jobs/recommendations — DATA_MODEL.md §4.7 */
export interface RecommendedJob {
  jobId: string;
  title: string;
  companyId: string;
  /** null si user-service est momentanément indisponible. */
  companyName: string | null;
  location: string;
  contractType: ContractType;
  experienceLevel: ExperienceLevel;
  publishedAt: string | null;
  /** Sur 100, même échelle que MatchScore.score. */
  score: number;
  /** AI-REC-05 — effet des préférences du candidat (pénalité de salaire, mobilité, critères respectés). */
  preferenceNotes?: string[];
}
