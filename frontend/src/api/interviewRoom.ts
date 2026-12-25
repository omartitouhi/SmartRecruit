import type { CodeLanguage, InterviewType, RunResult } from '../types';
import { apiClient, isMocked } from './client';
import { mockInterviewRoomApi } from './mock/interviewRoom';

/** Salle de visio d'un entretien (BE-INT-05, API_CONTRACTS.md §7.3). */
export interface RoomInfo {
  applicationId: string;
  jobId: string;
  candidateId: string;
  jobTitle: string | null;
  candidateName: string | null;
  type: InterviewType | null;
  scheduledAt: string;
  durationMinutes: number;
  opensAt: string;
  closesAt: string;
  open: boolean;
}

export interface MediaState {
  micOn: boolean;
  camOn: boolean;
  sharing: boolean;
}

export interface RoomParticipant extends MediaState {
  peerId: string;
  displayName: string;
  candidate: boolean;
  me: boolean;
}

export interface RoomChatMessage {
  id: number;
  from: string;
  author: string;
  content: string;
  sentAt: string;
}

export interface RoomSync {
  participants: RoomParticipant[];
  signals: { id: number; from: string; data: string }[];
  /** null : aucun message de plus que ceux déjà reçus. */
  chat: RoomChatMessage[] | null;
  closesAt: string;
}

export interface InterviewRoomApi {
  info(applicationId: string): Promise<RoomInfo>;
  join(applicationId: string, media: MediaState): Promise<{ peerId: string; iceServers: RTCIceServer[] }>;
  sync(applicationId: string, peerId: string, body: { media: MediaState; received: number[]; chatCount: number }): Promise<RoomSync>;
  signal(applicationId: string, peerId: string, to: string, data: string): Promise<void>;
  chat(applicationId: string, peerId: string, content: string): Promise<void>;
  /** Lance le code de l'éditeur partagé (BE-CODE-04). */
  run(applicationId: string, peerId: string, language: CodeLanguage, code: string, input: string): Promise<RunResult>;
  leave(applicationId: string, peerId: string): Promise<void>;
}

const base = (applicationId: string) => `/applications/${applicationId}/interview/room`;

export const httpInterviewRoomApi: InterviewRoomApi = {
  async info(applicationId) {
    return (await apiClient.get<RoomInfo>(base(applicationId))).data;
  },
  async join(applicationId, media) {
    return (await apiClient.post<{ peerId: string; iceServers: RTCIceServer[] }>(`${base(applicationId)}/peers`, media)).data;
  },
  async sync(applicationId, peerId, body) {
    return (await apiClient.post<RoomSync>(`${base(applicationId)}/peers/${peerId}/sync`, body, { timeout: 10_000 })).data;
  },
  async signal(applicationId, peerId, to, data) {
    await apiClient.post(`${base(applicationId)}/peers/${peerId}/signals`, { to, data });
  },
  async chat(applicationId, peerId, content) {
    await apiClient.post(`${base(applicationId)}/peers/${peerId}/chat`, { content });
  },
  async run(applicationId, peerId, language, code, input) {
    return (await apiClient.post<RunResult>(`${base(applicationId)}/peers/${peerId}/run`, { language, code, input }, { timeout: 60_000 })).data;
  },
  async leave(applicationId, peerId) {
    await apiClient.delete(`${base(applicationId)}/peers/${peerId}`);
  },
};

export const interviewRoomApi: InterviewRoomApi = isMocked('applications') ? mockInterviewRoomApi : httpInterviewRoomApi;
