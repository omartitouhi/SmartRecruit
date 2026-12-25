import type { ApplicationStatus, RejectionReason } from '../types';
import { apiClient, isMocked } from './client';
import { mockCopilotApi } from './mock/copilot';

/** Donnée de l'application sur laquelle s'appuie une réponse. */
export interface CopilotSource {
  /** `O-` offre, `C-` candidature, `T-` profil de la CVthèque ; la réponse la cite entre crochets. */
  ref: string;
  kind: 'OFFER' | 'APPLICATION' | 'TALENT';
  /** « Candidat n°… » tant que l'identité est masquée. */
  label: string;
  detail: string;
  evidence: string[];
  jobId: string | null;
  applicationId: string | null;
  candidateId: string | null;
  firstName: string | null;
  anonymous: boolean;
}

/** Action préparée : rien n'est fait tant que le recruteur ne confirme pas. */
export interface CopilotAction {
  type: 'REJECT' | 'MESSAGE' | 'MOVE' | 'INVITE';
  jobId: string;
  jobTitle: string;
  recipients: CopilotSource[];
  message: string;
  rejectionReason: RejectionReason | null;
  status: ApplicationStatus | null;
  stageId: string | null;
  stageName: string | null;
}

/** Pourquoi la réponse vient des règles : moteur choisi, clé absente, ou LLM en panne. */
export type CopilotLimitation = 'RULES_ENGINE' | 'NO_KEY' | 'LLM_FAILED';

export interface CopilotStatus {
  engine: 'llm' | 'rules';
  limitation: CopilotLimitation | null;
}

export interface CopilotAnswer extends CopilotStatus {
  reply: string;
  sources: CopilotSource[];
  actions: CopilotAction[];
  /** Nombres de la réponse introuvables dans les données lues. */
  unverifiedNumbers: string[];
}

export interface CopilotTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface CopilotQuestion {
  message: string;
  /** Offre de la page affichée : « cette offre ». */
  jobId?: string;
  /** 10 tours au plus. */
  history: CopilotTurn[];
  /** Sources des réponses précédentes, 200 au plus. */
  known: CopilotSource[];
}

export const COPILOT_MESSAGE_MAX = 1000;
export const COPILOT_HISTORY_MAX = 10;
export const COPILOT_KNOWN_MAX = 200;

/** Copilote des recruteurs (AI-COPILOT-01). La conversation n'est pas gardée par le serveur. */
export interface CopilotApi {
  status(): Promise<CopilotStatus>;
  /** 429 au-delà de 20 messages par minute. */
  ask(question: CopilotQuestion): Promise<CopilotAnswer>;
}

export const httpCopilotApi: CopilotApi = {
  async status() {
    return (await apiClient.get<CopilotStatus>('/ai/copilot/status')).data;
  },
  async ask(question) {
    return (await apiClient.post<CopilotAnswer>('/ai/copilot/chat', question)).data;
  },
};

export const copilotApi: CopilotApi = isMocked('applications') ? mockCopilotApi : httpCopilotApi;
