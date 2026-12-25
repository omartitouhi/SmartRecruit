import type { ContractType, MatchScore, WorkMode } from '../types';
import type { CoverLetterDraft } from './applications';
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
  /** Minutes avant le début où prévenir le candidat (0 : au début) ; null : jamais. */
  remindBefore: number | null;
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
  statusHistory: { status: TrackedStatus; changedAt: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface Tracked extends Omit<TrackedSummary, 'notesCount'> {
  description: string | null;
  skills: string[];
  notes: TrackedNote[];
  coverLetter: string | null;
}

/** Compatibilité du CV avec l'offre (AI-TRACK-03). */
export interface TrackedMatch {
  match: MatchScore;
  /** Compétences de l'offre absentes du CV. */
  missingSkills: string[];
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
  /** 422 sans CV analysé. Rien n'est enregistré. */
  match(id: string): Promise<TrackedMatch>;
  /** Brouillon de lettre (AI-TRACK-04), à relire ; 422 sans CV analysé. */
  draftLetter(id: string): Promise<CoverLetterDraft>;
  /** Garde la lettre avec l'offre ; un texte vide l'efface. */
  saveLetter(id: string, text: string): Promise<Tracked>;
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
  async match(id) {
    return (await apiClient.post<TrackedMatch>(`/ai/external-jobs/${id}/match`)).data;
  },
  async draftLetter(id) {
    return (await apiClient.post<CoverLetterDraft>(`/ai/external-jobs/${id}/cover-letter`)).data;
  },
  async saveLetter(id, text) {
    return (await apiClient.put<Tracked>(`${BASE}/${id}/cover-letter`, { text })).data;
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
