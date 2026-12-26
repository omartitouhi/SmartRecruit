import { apiClient, isMocked } from './client';
import { mockControlApi } from './mock/control';

/** Clés de l'énumération Feature de dashboard-service et des chemins gardés par la gateway. */
export type FeatureKey =
  | 'ai-recommendation' | 'ai-skill-gap' | 'ai-career-path' | 'ai-practice' | 'ai-assistant' | 'ai-tracker'
  | 'ai-copilot' | 'ai-offer-writing' | 'cv-import' | 'campaigns' | 'mentoring' | 'events';

export interface FeatureState {
  key: FeatureKey;
  /** null : jamais changé à l'écran, la configuration du serveur s'applique. */
  enabled: boolean | null;
  updatedAt: string | null;
}

export type AnnouncementTone = 'INFO' | 'WARNING';
export type AnnouncementAudience = 'ALL' | 'CANDIDATE' | 'RECRUITER';

export interface PublicAnnouncement {
  id: string;
  message: string;
  tone: AnnouncementTone;
}

export interface Announcement extends PublicAnnouncement {
  audience: AnnouncementAudience;
  startsAt: string;
  /** null : jusqu'à sa suppression. */
  endsAt: string | null;
}

export interface NewAnnouncement {
  message: string;
  tone: AnnouncementTone;
  audience: AnnouncementAudience;
  startsAt: string | null;
  endsAt: string | null;
}

export type AiFeature =
  | 'CV' | 'OFFER_WRITING' | 'MATCHING' | 'PRACTICE' | 'INTERVIEW' | 'TRACKER' | 'ASSISTANT' | 'COPILOT' | 'SEARCH' | 'APPLICATION' | 'OTHER';

export interface AiUsageFigures {
  calls: number;
  failures: number;
  prompt_tokens: number;
  completion_tokens: number;
  /** En dollars, comme sur la facture d'OpenRouter. */
  cost: number;
}

export interface AiUsage {
  /** false : l'IA suit des règles locales, sans appel payant. */
  llm: boolean;
  model: string;
  total: AiUsageFigures;
  days: (AiUsageFigures & { day: string })[];
  features: (AiUsageFigures & { feature: AiFeature })[];
}

export interface ControlApi {
  /** BE-CTRL-01 — ADMIN. */
  features(): Promise<FeatureState[]>;
  /** ADMIN ; pris en compte par la gateway en dix secondes. */
  switchFeature(key: FeatureKey, enabled: boolean): Promise<FeatureState>;
  /** BE-CTRL-02 : annonces en cours pour la personne connectée, ou pour un visiteur. */
  currentAnnouncements(): Promise<PublicAnnouncement[]>;
  /** ADMIN : toutes, y compris à venir et finies. */
  announcements(): Promise<Announcement[]>;
  announce(announcement: NewAnnouncement): Promise<Announcement>;
  removeAnnouncement(id: string): Promise<void>;
  /** AI-USAGE-01 — ADMIN ; jours AAAA-MM-JJ, inclus. */
  aiUsage(from: string, to: string): Promise<AiUsage>;
}

const BASE = '/dashboard/admin/control';

export const httpControlApi: ControlApi = {
  async features() {
    return (await apiClient.get<FeatureState[]>(`${BASE}/features`)).data;
  },
  async switchFeature(key, enabled) {
    return (await apiClient.put<FeatureState>(`${BASE}/features/${key}`, { enabled })).data;
  },
  async currentAnnouncements() {
    return (await apiClient.get<PublicAnnouncement[]>('/dashboard/announcements')).data;
  },
  async announcements() {
    return (await apiClient.get<Announcement[]>(`${BASE}/announcements`)).data;
  },
  async announce(announcement) {
    return (await apiClient.post<Announcement>(`${BASE}/announcements`, announcement)).data;
  },
  async removeAnnouncement(id) {
    await apiClient.delete(`${BASE}/announcements/${id}`);
  },
  async aiUsage(from, to) {
    return (await apiClient.get<AiUsage>('/ai/usage', { params: { from, to } })).data;
  },
};

export const controlApi: ControlApi = isMocked('dashboard') ? mockControlApi : httpControlApi;
