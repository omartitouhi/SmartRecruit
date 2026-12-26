import type {
  Application,
  ApplicationNote,
  ApplicationStatus,
  ApplicationSummary,
  EvaluationRequest,
  EvaluationSummary,
  InterviewEvaluation,
  InterviewProposalRequest,
  InterviewQuestionsResult,
  InterviewRequest,
  MatchScore,
  PendingApplication,
  Referral,
  RejectionReason,
  SkillGapResult,
  UpcomingInterview,
} from '../types';
import { sourceOf } from '../lib/applicationSource';
import { apiClient, isMocked } from './client';
import { mockApplicationsApi } from './mock/applications';

/** Options d'un changement de statut (EXT-APP-01/02) : `interview` seulement vers INTERVIEW. */
export interface StatusChangeOptions {
  /** Explication adressée au candidat, 2000 caractères au plus. */
  message?: string;
  interview?: InterviewRequest;
  /** BE-APP-08 — seulement vers REJECTED. */
  rejectionReason?: RejectionReason;
  /** BE-PIPE-02 — étape visée, dont le statut est celui demandé. */
  stageId?: string;
}

/** BE-PIPE-05 — déplacement de plusieurs candidatures ; `{prenom}` et `{offre}` sont remplacés dans le message. */
export interface BulkMove {
  /** 100 au plus. */
  applicationIds: string[];
  status: ApplicationStatus;
  stageId?: string;
  message?: string;
  rejectionReason?: RejectionReason;
}

/** Chaque candidature réussit ou échoue pour son compte. */
export interface BulkMoveResult {
  updated: Application[];
  failed: { applicationId: string; error: string }[];
}

export interface NoteRequest {
  content: string;
  /** 1..5, facultative. */
  rating?: number | null;
}

/** Réponse à une question de présélection (BE-JOB-09) : YES, NO, un choix ou un texte. */
export interface ScreeningReply {
  questionId: string;
  answer: string;
}

export interface CoverLetterDraft {
  letter: string;
  matchedSkills: string[];
  engine: string;
}

export interface ApplicationsApi {
  /** Lettre de motivation facultative (5000 caractères) ; 409 si la date limite de l'offre est passée. */
  apply(jobId: string, coverLetter?: string, answers?: ScreeningReply[]): Promise<Application>;
  /** BE-APP-11 — mêmes contrôles que `apply` pour un compte à l'email non vérifié ; remplace une demande à la même offre. */
  applyPending(jobId: string, coverLetter?: string, answers?: ScreeningReply[]): Promise<PendingApplication>;
  pending(): Promise<PendingApplication[]>;
  /** AI-APP-01 — brouillon de lettre pour le candidat connecté ; 422 sans CV analysé. */
  coverLetter(candidateId: string, jobId: string): Promise<CoverLetterDraft>;
  /** BE-APP-10 — invite une personne à postuler par email ; 409 si elle est déjà cooptée pour l'offre. */
  refer(jobId: string, email: string, message?: string): Promise<Referral>;
  /** BE-INT-05 — créneaux libres selon les disponibilités et les entretiens du recruteur (instants ISO). */
  suggestSlots(applicationId: string, durationMinutes?: number): Promise<string[]>;
  /** BE-DASH-04 — fichier CSV des candidatures d'une offre (nom, statut, score, date) ; l'export est audité. */
  exportCsv(jobId: string): Promise<Blob>;
  mine(): Promise<Application[]>;
  /** Triées par score décroissant (sans score en dernier), sans les candidatures retirées. */
  forJob(jobId: string): Promise<Application[]>;
  /** Recruteur propriétaire. Transitions autorisées : APPLICATION_STATUS_TRANSITIONS, jamais WITHDRAWN (sinon 400). */
  updateStatus(applicationId: string, status: ApplicationStatus, options?: StatusChangeOptions): Promise<Application>;
  /** BE-PIPE-05 — mêmes règles que `updateStatus` pour chaque candidature. */
  bulkMove(move: BulkMove): Promise<BulkMoveResult>;
  /** Planifie ou replanifie l'entretien ; 409 si la candidature n'est pas au statut INTERVIEW. */
  scheduleInterview(applicationId: string, interview: InterviewRequest): Promise<Application>;
  /** Recruteur : entretiens à venir de son entreprise, plus proches d'abord (50 au plus). */
  upcomingInterviews(): Promise<UpcomingInterview[]>;
  /** BE-INT-01 — propose 1 à 5 créneaux (remplace la proposition en cours) ; 409 hors INTERVIEW, 400 créneau passé. */
  proposeInterview(applicationId: string, proposal: InterviewProposalRequest): Promise<Application>;
  /** BE-INT-01 — annule l'entretien ; 409 si aucun ou déjà annulé. */
  cancelInterview(applicationId: string): Promise<Application>;
  /** BE-INT-02 — le candidat confirme un créneau ; 409 si créneau inconnu ou passé, ou entretien déjà confirmé. */
  confirmInterview(applicationId: string, slotId: string): Promise<Application>;
  /** BE-INT-02 — fichier iCalendar de l'entretien confirmé (candidat ou recruteurs de l'entreprise) ; 409 sinon. */
  interviewCalendar(applicationId: string): Promise<Blob>;
  /** Notes d'équipe, de la plus ancienne à la plus récente (recruteur membre ou admin). */
  notes(applicationId: string): Promise<ApplicationNote[]>;
  addNote(applicationId: string, note: NoteRequest): Promise<ApplicationNote>;
  /** Remplace le contenu et l'évaluation ; seulement par l'auteur de la note (403 sinon). */
  updateNote(applicationId: string, noteId: string, note: NoteRequest): Promise<ApplicationNote>;
  /** Seulement par l'auteur de la note (403 sinon). */
  deleteNote(applicationId: string, noteId: string): Promise<void>;
  /** Le candidat retire sa candidature (204) ; seulement depuis RECEIVED ou IN_REVIEW, sinon 409. */
  withdraw(applicationId: string): Promise<void>;
  /** Score expliqué du candidat connecté pour une offre, avant de postuler ; 422 sans CV analysé. */
  matchPreview(jobId: string): Promise<MatchScore>;
  /** Compétences manquantes (ai-service). */
  skillGap(candidateId: string, jobId: string): Promise<SkillGapResult>;
  /** AI-INT-01 — 8 à 10 questions d'entretien par catégorie (recruteur) ; 422 si le CV n'est pas analysé. */
  interviewQuestions(candidateId: string, jobId: string): Promise<InterviewQuestionsResult>;
  /** AI-APP-02 — résumé en 3 phrases (recruteur) ; 422 si le CV n'est pas analysé. */
  summary(candidateId: string, jobId: string): Promise<ApplicationSummary>;
  /** BE-INT-03 — synthèse des évaluations d'un tour d'entretiens, celui en cours par défaut (recruteur membre ou admin). */
  evaluations(applicationId: string, round?: number): Promise<EvaluationSummary>;
  /** BE-INT-03 — crée ou remplace l'évaluation du recruteur connecté ; 409 si l'entretien n'est ni confirmé ni passé. */
  saveEvaluation(applicationId: string, evaluation: EvaluationRequest): Promise<InterviewEvaluation>;
}

const applyBody = (jobId: string, coverLetter?: string, answers?: ScreeningReply[]) => ({
  jobId,
  ...(coverLetter?.trim() ? { coverLetter: coverLetter.trim() } : {}),
  ...(answers?.length ? { answers } : {}),
  ...(sourceOf(jobId) ? { source: sourceOf(jobId) } : {}),
});

// application-service — API_CONTRACTS.md §3.
export const httpApplicationsApi: ApplicationsApi = {
  async apply(jobId, coverLetter, answers) {
    return (await apiClient.post<Application>('/applications', applyBody(jobId, coverLetter, answers))).data;
  },
  async applyPending(jobId, coverLetter, answers) {
    return (await apiClient.post<PendingApplication>('/applications/pending', applyBody(jobId, coverLetter, answers))).data;
  },
  async pending() {
    return (await apiClient.get<PendingApplication[]>('/applications/pending')).data;
  },
  async coverLetter(candidateId, jobId) {
    return (await apiClient.post<CoverLetterDraft>('/ai/cover-letter', { candidateId, jobId })).data;
  },
  async refer(jobId, email, message) {
    return (await apiClient.post<Referral>('/applications/referrals', { jobId, email, message: message?.trim() || null })).data;
  },
  async suggestSlots(applicationId, durationMinutes = 60) {
    return (await apiClient.get<string[]>(`/applications/${applicationId}/interview/suggestions`, { params: { durationMinutes } })).data;
  },
  async exportCsv(jobId) {
    return (await apiClient.get<Blob>('/applications/export', { params: { jobId }, responseType: 'blob' })).data;
  },
  async mine() {
    return (await apiClient.get<Application[]>('/applications/me')).data;
  },
  async forJob(jobId) {
    return (await apiClient.get<Application[]>('/applications', { params: { jobId } })).data;
  },
  async updateStatus(applicationId, status, options = {}) {
    const body = {
      status,
      ...(options.message?.trim() ? { message: options.message.trim() } : {}),
      ...(options.interview ? { interview: options.interview } : {}),
      ...(options.rejectionReason ? { rejectionReason: options.rejectionReason } : {}),
      ...(options.stageId ? { stageId: options.stageId } : {}),
    };
    return (await apiClient.patch<Application>(`/applications/${applicationId}/status`, body)).data;
  },
  async bulkMove(move) {
    return (await apiClient.post<BulkMoveResult>('/applications/bulk/moves', move)).data;
  },
  // EXT-APP-02 / EXT-APP-03 — API_CONTRACTS.md §7.3, §7.4.
  async scheduleInterview(applicationId, interview) {
    return (await apiClient.put<Application>(`/applications/${applicationId}/interview`, interview)).data;
  },
  async upcomingInterviews() {
    return (await apiClient.get<UpcomingInterview[]>('/applications/interviews/upcoming')).data;
  },
  // BE-INT-01 / BE-INT-02 — API_CONTRACTS.md §7.3.
  async proposeInterview(applicationId, proposal) {
    return (await apiClient.post<Application>(`/applications/${applicationId}/interview`, proposal)).data;
  },
  async cancelInterview(applicationId) {
    return (await apiClient.delete<Application>(`/applications/${applicationId}/interview`)).data;
  },
  async confirmInterview(applicationId, slotId) {
    return (await apiClient.post<Application>(`/applications/${applicationId}/interview/confirm`, { slotId })).data;
  },
  async interviewCalendar(applicationId) {
    return (await apiClient.get<Blob>(`/applications/${applicationId}/interview.ics`, { responseType: 'blob' })).data;
  },
  async notes(applicationId) {
    return (await apiClient.get<ApplicationNote[]>(`/applications/${applicationId}/notes`)).data;
  },
  async addNote(applicationId, note) {
    return (await apiClient.post<ApplicationNote>(`/applications/${applicationId}/notes`, note)).data;
  },
  async updateNote(applicationId, noteId, note) {
    return (await apiClient.put<ApplicationNote>(`/applications/${applicationId}/notes/${noteId}`, note)).data;
  },
  async deleteNote(applicationId, noteId) {
    await apiClient.delete(`/applications/${applicationId}/notes/${noteId}`);
  },
  async withdraw(applicationId) {
    await apiClient.delete(`/applications/${applicationId}`);
  },
  async matchPreview(jobId) {
    return (await apiClient.get<MatchScore>('/applications/match-preview', { params: { jobId } })).data;
  },
  // ai-service — DATA_MODEL.md §4.4.
  async skillGap(candidateId, jobId) {
    return (await apiClient.get<SkillGapResult>(`/ai/skill-gap/candidates/${candidateId}/jobs/${jobId}`)).data;
  },
  // AI-INT-01 — DATA_MODEL.md §4.9.
  async interviewQuestions(candidateId, jobId) {
    return (await apiClient.post<InterviewQuestionsResult>('/ai/interview/questions', { candidateId, jobId })).data;
  },
  async summary(candidateId, jobId) {
    return (await apiClient.post<ApplicationSummary>('/ai/applications/summary', { candidateId, jobId })).data;
  },
  // BE-INT-03 — API_CONTRACTS.md §7.7.
  async evaluations(applicationId, round) {
    return (await apiClient.get<EvaluationSummary>(`/applications/${applicationId}/evaluations`, round ? { params: { round } } : undefined)).data;
  },
  async saveEvaluation(applicationId, evaluation) {
    return (await apiClient.put<InterviewEvaluation>(`/applications/${applicationId}/evaluations/me`, evaluation)).data;
  },
};

export const applicationsApi: ApplicationsApi = isMocked('applications') ? mockApplicationsApi : httpApplicationsApi;
