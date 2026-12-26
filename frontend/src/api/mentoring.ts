import { apiClient, isMocked } from './client';
import { httpRoomCallApi, type RoomCallApi } from './interviewRoom';
import { mockMentoringApi } from './mock/mentoring';

export type MentoringKind = 'ADVICE' | 'MOCK_INTERVIEW';

export interface MentorProfileInput {
  headline: string;
  bio: string;
  topics: string[];
  /** false : plus de nouvelle réservation, les séances déjà réservées ont lieu. */
  active: boolean;
}

export interface MentorProfile extends MentorProfileInput {
  name: string;
  company: string | null;
  /** null tant que personne n'a noté une séance. */
  rating: number | null;
  sessions: number;
}

export interface MentoringSlot {
  id: string;
  startsAt: string;
  durationMinutes: number;
}

export interface Mentor extends Omit<MentorProfile, 'active'> {
  id: string;
  companyId: string;
  slots: MentoringSlot[];
}

interface SessionBase extends MentoringSlot {
  /** Fermeture de la salle. */
  closesAt: string;
  cancelled: boolean;
  /** Conseils écrits par le mentor après la séance. */
  feedback: string | null;
  rating: number | null;
  ratingComment: string | null;
}

/** Séance du candidat connecté. */
export interface MentoringBooking extends SessionBase {
  kind: MentoringKind;
  goal: string;
  mentorName: string | null;
  company: string | null;
}

/** Séance ou créneau libre (`kind` null) du mentor connecté. */
export interface MentorSession extends SessionBase {
  kind: MentoringKind | null;
  goal: string | null;
  candidateName: string | null;
}

export interface MentoringRoomInfo {
  id: string;
  kind: MentoringKind;
  otherName: string | null;
  scheduledAt: string;
  durationMinutes: number;
  opensAt: string;
  closesAt: string;
  open: boolean;
}

/** BE-MENT-01 à 03 — des recruteurs donnent de leur temps, les candidats réservent un conseil ou un entretien blanc. */
export interface MentoringApi {
  /** null : le recruteur n'est pas mentor. */
  myProfile(): Promise<MentorProfile | null>;
  saveProfile(profile: MentorProfileInput): Promise<MentorProfile>;
  mySessions(): Promise<MentorSession[]>;
  addSlots(startsAt: string[], durationMinutes: number): Promise<MentorSession[]>;
  /** Retire un créneau libre, annule une séance réservée. */
  cancel(sessionId: string): Promise<void>;
  giveFeedback(sessionId: string, feedback: string): Promise<MentorSession>;

  mentors(): Promise<Mentor[]>;
  bookings(): Promise<MentoringBooking[]>;
  /** 409 si le créneau vient d'être pris, ou au-delà de trois séances à venir. */
  book(slotId: string, kind: MentoringKind, goal: string): Promise<MentoringBooking>;
  giveUp(sessionId: string): Promise<void>;
  rate(sessionId: string, rating: number, comment: string | null): Promise<MentoringBooking>;

  roomInfo(sessionId: string): Promise<MentoringRoomInfo>;
  room: RoomCallApi;
}

const BASE = '/mentoring';

export const httpMentoringApi: MentoringApi = {
  async myProfile() {
    const { status, data } = await apiClient.get<MentorProfile>(`${BASE}/me`);
    return status === 204 ? null : data;
  },
  async saveProfile(profile) {
    return (await apiClient.put<MentorProfile>(`${BASE}/me`, profile)).data;
  },
  async mySessions() {
    return (await apiClient.get<MentorSession[]>(`${BASE}/me/sessions`)).data;
  },
  async addSlots(startsAt, durationMinutes) {
    return (await apiClient.post<MentorSession[]>(`${BASE}/me/sessions`, { startsAt, durationMinutes })).data;
  },
  async cancel(sessionId) {
    await apiClient.delete(`${BASE}/me/sessions/${sessionId}`);
  },
  async giveFeedback(sessionId, feedback) {
    return (await apiClient.put<MentorSession>(`${BASE}/me/sessions/${sessionId}/feedback`, { feedback })).data;
  },
  async mentors() {
    return (await apiClient.get<Mentor[]>(`${BASE}/mentors`)).data;
  },
  async bookings() {
    return (await apiClient.get<MentoringBooking[]>(`${BASE}/bookings`)).data;
  },
  async book(slotId, kind, goal) {
    return (await apiClient.put<MentoringBooking>(`${BASE}/sessions/${slotId}/booking`, { kind, goal })).data;
  },
  async giveUp(sessionId) {
    await apiClient.delete(`${BASE}/sessions/${sessionId}/booking`);
  },
  async rate(sessionId, rating, comment) {
    return (await apiClient.put<MentoringBooking>(`${BASE}/sessions/${sessionId}/rating`, { rating, comment })).data;
  },
  async roomInfo(sessionId) {
    return (await apiClient.get<MentoringRoomInfo>(`${BASE}/sessions/${sessionId}/room`)).data;
  },
  room: httpRoomCallApi((sessionId) => `${BASE}/sessions/${sessionId}/room`),
};

export const mentoringApi: MentoringApi = isMocked('applications') ? mockMentoringApi : httpMentoringApi;
