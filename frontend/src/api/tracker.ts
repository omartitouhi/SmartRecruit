import type { ContractType, WorkMode } from '../types';
import { apiClient, isMocked } from './client';
import { mockTrackerApi } from './mock/tracker';

/** Statut d'une candidature faite sur un autre site (BE-TRACK-01), choisi par le candidat, dans n'importe quel ordre. */
export type TrackedStatus = 'TO_APPLY' | 'APPLIED' | 'INTERVIEW' | 'OFFER' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN';
export type TrackedEventType = 'INTERVIEW' | 'FOLLOW_UP' | 'OTHER';

/** Ce que l'IA a lu dans l'offre (AI-TRACK-01), à relire avant d'enregistrer ; null : absent de l'offre. */
export interface TrackedOffer {
  title: string | null;
  company: string | null;
  location: string | null;
  contractType: ContractType | null;
  workMode: WorkMode | null;
  salary: string | null;
  /** Site de l'offre, « LinkedIn ». */
  source: string | null;
  url: string | null;
  description: string | null;
  skills: string[];
  /** `YYYY-MM-DD` */
  deadline: string | null;
}

export interface TrackedInput extends TrackedOffer {
  title: string;
  appliedOn: string | null;
  /** Compte seulement à la création. */
  status?: TrackedStatus;
}

export interface TrackedEventInput {
  type: TrackedEventType;
  title: string;
  startsAt: string;
  durationMinutes: number;
  location: string | null;
}

export interface TrackedEvent extends TrackedEventInput {
  id: string;
}

export interface TrackedNote {
  id: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

/** Ligne de la liste, du tableau et du calendrier. */
export interface TrackedSummary extends Omit<TrackedOffer, 'description' | 'skills'> {
  id: string;
  title: string;
  status: TrackedStatus;
  appliedOn: string | null;
  notesCount: number;
  /** Dans l'ordre des dates. */
  events: TrackedEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface Tracked extends Omit<TrackedSummary, 'notesCount'> {
  description: string | null;
  skills: string[];
  statusHistory: { status: TrackedStatus; changedAt: string }[];
  notes: TrackedNote[];
}

export interface TrackerApi {
  /** Lit une offre depuis son lien ou son texte ; 422 si la page ne se lit pas. Rien n'est enregistré. */
  read(source: { url?: string; text?: string }): Promise<TrackedOffer>;
  list(): Promise<TrackedSummary[]>;
  get(id: string): Promise<Tracked>;
  create(input: TrackedInput): Promise<Tracked>;
  update(id: string, input: TrackedInput): Promise<Tracked>;
  move(id: string, status: TrackedStatus): Promise<Tracked>;
  remove(id: string): Promise<void>;
  addNote(id: string, text: string): Promise<Tracked>;
  editNote(id: string, noteId: string, text: string): Promise<Tracked>;
  deleteNote(id: string, noteId: string): Promise<Tracked>;
  addEvent(id: string, event: TrackedEventInput): Promise<Tracked>;
  editEvent(id: string, eventId: string, event: TrackedEventInput): Promise<Tracked>;
  deleteEvent(id: string, eventId: string): Promise<Tracked>;
}

const BASE = '/applications/tracked';

export const httpTrackerApi: TrackerApi = {
  async read(source) {
    return (await apiClient.post<TrackedOffer>('/ai/external-jobs/read', source)).data;
  },
  async list() {
    return (await apiClient.get<TrackedSummary[]>(BASE)).data;
  },
  async get(id) {
    return (await apiClient.get<Tracked>(`${BASE}/${id}`)).data;
  },
  async create(input) {
    return (await apiClient.post<Tracked>(BASE, input)).data;
  },
  async update(id, input) {
    return (await apiClient.put<Tracked>(`${BASE}/${id}`, input)).data;
  },
  async move(id, status) {
    return (await apiClient.patch<Tracked>(`${BASE}/${id}/status`, { status })).data;
  },
  async remove(id) {
    await apiClient.delete(`${BASE}/${id}`);
  },
  async addNote(id, text) {
    return (await apiClient.post<Tracked>(`${BASE}/${id}/notes`, { text })).data;
  },
  async editNote(id, noteId, text) {
    return (await apiClient.put<Tracked>(`${BASE}/${id}/notes/${noteId}`, { text })).data;
  },
  async deleteNote(id, noteId) {
    return (await apiClient.delete<Tracked>(`${BASE}/${id}/notes/${noteId}`)).data;
  },
  async addEvent(id, event) {
    return (await apiClient.post<Tracked>(`${BASE}/${id}/events`, event)).data;
  },
  async editEvent(id, eventId, event) {
    return (await apiClient.put<Tracked>(`${BASE}/${id}/events/${eventId}`, event)).data;
  },
  async deleteEvent(id, eventId) {
    return (await apiClient.delete<Tracked>(`${BASE}/${id}/events/${eventId}`)).data;
  },
};

export const trackerApi: TrackerApi = isMocked('applications') ? mockTrackerApi : httpTrackerApi;
