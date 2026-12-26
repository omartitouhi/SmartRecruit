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

/** Une salle, d'entretien ou de mentorat : `roomId` est celui de la candidature ou de la séance. */
export interface RoomCallApi {
  join(roomId: string, media: MediaState): Promise<{ peerId: string; iceServers: RTCIceServer[] }>;
  sync(roomId: string, peerId: string, body: { media: MediaState; received: number[]; chatCount: number }): Promise<RoomSync>;
  signal(roomId: string, peerId: string, to: string, data: string): Promise<void>;
  chat(roomId: string, peerId: string, content: string): Promise<void>;
  /** Lance le code de l'éditeur partagé (BE-CODE-04). */
  run(roomId: string, peerId: string, language: CodeLanguage, code: string, input: string): Promise<RunResult>;
  leave(roomId: string, peerId: string): Promise<void>;
}

export interface InterviewRoomApi extends RoomCallApi {
  info(applicationId: string): Promise<RoomInfo>;
}

export const httpRoomCallApi = (base: (roomId: string) => string): RoomCallApi => ({
  async join(roomId, media) {
    return (await apiClient.post<{ peerId: string; iceServers: RTCIceServer[] }>(`${base(roomId)}/peers`, media)).data;
  },
  async sync(roomId, peerId, body) {
    return (await apiClient.post<RoomSync>(`${base(roomId)}/peers/${peerId}/sync`, body, { timeout: 10_000 })).data;
  },
  async signal(roomId, peerId, to, data) {
    await apiClient.post(`${base(roomId)}/peers/${peerId}/signals`, { to, data });
  },
  async chat(roomId, peerId, content) {
    await apiClient.post(`${base(roomId)}/peers/${peerId}/chat`, { content });
  },
  async run(roomId, peerId, language, code, input) {
    return (await apiClient.post<RunResult>(`${base(roomId)}/peers/${peerId}/run`, { language, code, input }, { timeout: 60_000 })).data;
  },
  async leave(roomId, peerId) {
    await apiClient.delete(`${base(roomId)}/peers/${peerId}`);
  },
});

const interviewRoom = (applicationId: string) => `/applications/${applicationId}/interview/room`;

export const httpInterviewRoomApi: InterviewRoomApi = {
  ...httpRoomCallApi(interviewRoom),
  async info(applicationId) {
    return (await apiClient.get<RoomInfo>(interviewRoom(applicationId))).data;
  },
};

export const interviewRoomApi: InterviewRoomApi = isMocked('applications') ? mockInterviewRoomApi : httpInterviewRoomApi;
