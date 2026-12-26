import type { CandidateSearchResult } from '../types';
import { apiClient, isMocked } from './client';
import { mockCampaignsApi, mockCompanyMessagesApi } from './mock/campaigns';

export type CampaignReply = 'INTERESTED' | 'DECLINED';

export interface CampaignRequest {
  listId: string;
  /** Seulement les candidats qui ont ce tag ; null : toute la liste. */
  tag: string | null;
  jobId: string | null;
  subject: string;
  /** `{prenom}` devient le prénom de chaque candidat. */
  message: string;
}

export interface Campaign {
  id: string;
  listName: string;
  tag: string | null;
  jobId: string | null;
  subject: string;
  message: string;
  sentAt: string;
  recipients: number;
  read: number;
  interested: number;
  declined: number;
}

export interface CampaignRecipient {
  id: string;
  /** null : ce candidat n'est plus visible de l'entreprise. */
  candidate: CandidateSearchResult | null;
  readAt: string | null;
  reply: CampaignReply | null;
  replyText: string | null;
  repliedAt: string | null;
}

/** Message reçu par le candidat connecté. */
export interface CompanyMessage {
  id: string;
  companyId: string;
  company: string | null;
  subject: string;
  message: string;
  jobId: string | null;
  sentAt: string;
  readAt: string | null;
  reply: CampaignReply | null;
  replyText: string | null;
  repliedAt: string | null;
}

/** BE-CAMP-01 — messages d'une entreprise à une liste de son vivier. */
export interface CampaignsApi {
  /** Les 100 derniers, le plus récent d'abord. */
  list(): Promise<Campaign[]>;
  /** `skipped` : candidats à qui l'entreprise a écrit depuis moins de sept jours. 409 s'il ne reste personne. */
  send(request: CampaignRequest): Promise<{ campaign: Campaign; skipped: number }>;
  recipients(campaignId: string): Promise<CampaignRecipient[]>;
}

/** BE-CAMP-02 — les mêmes messages, vus par le candidat. */
export interface CompanyMessagesApi {
  received(): Promise<CompanyMessage[]>;
  markRead(id: string): Promise<void>;
  /** La réponse peut être changée. */
  reply(id: string, reply: CampaignReply, text: string | null): Promise<void>;
}

const SENT = '/users/talent-campaigns';
const RECEIVED = '/users/candidates/me/company-messages';

export const httpCampaignsApi: CampaignsApi = {
  async list() {
    return (await apiClient.get<Campaign[]>(SENT)).data;
  },
  async send(request) {
    return (await apiClient.post<{ campaign: Campaign; skipped: number }>(SENT, request)).data;
  },
  async recipients(campaignId) {
    return (await apiClient.get<CampaignRecipient[]>(`${SENT}/${campaignId}/recipients`)).data;
  },
};

export const httpCompanyMessagesApi: CompanyMessagesApi = {
  async received() {
    return (await apiClient.get<CompanyMessage[]>(RECEIVED)).data;
  },
  async markRead(id) {
    await apiClient.put(`${RECEIVED}/${id}/read`);
  },
  async reply(id, reply, text) {
    await apiClient.put(`${RECEIVED}/${id}/reply`, { reply, text });
  },
};

export const campaignsApi: CampaignsApi = isMocked('companies') ? mockCampaignsApi : httpCampaignsApi;
export const companyMessagesApi: CompanyMessagesApi = isMocked('companies') ? mockCompanyMessagesApi : httpCompanyMessagesApi;
