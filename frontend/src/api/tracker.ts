import type { ContractType, MatchScore, ResumeTemplate, WorkMode } from '../types';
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

/** Signe d'une offre douteuse (AI-TRACK-07), avec le passage qui l'explique. */
export interface OfferWarning {
  code: string;
  title: string;
  advice: string;
  quote: string;
}

export interface ReadOffer extends TrackedOffer {
  warnings: OfferWarning[];
}

/** CV du profil présenté pour l'offre : `skills` dans l'ordre d'affichage, les autres sont masquées. */
export interface AdaptedCv {
  template: ResumeTemplate;
  headline: string | null;
  about: string | null;
  skills: string[];
}

/** Proposition d'adaptation (AI-TRACK-05). `missingSkills` : demandées par l'offre, absentes du profil. */
export interface CvAdaptation extends Omit<AdaptedCv, 'template'> {
  missingSkills: string[];
}

/** Ce que l'employeur propose, noté par le candidat ; null : non précisé. Salaire et prime nets, en dinars. */
export interface ReceivedOffer {
  monthlySalary: number | null;
  yearlyBonus: number | null;
  /** Jours de télétravail par semaine. */
  remoteDays: number | null;
  /** Trajet aller. */
  commuteMinutes: number | null;
  leaveDays: number | null;
  /** `YYYY-MM-DD` */
  startOn: string | null;
  /** `YYYY-MM-DD` */
  answerBy: string | null;
  benefits: string | null;
}

export interface TrackedContactInput {
  name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
}

export interface TrackedContact extends TrackedContactInput {
  id: string;
}

export type SentDocumentType = 'CV' | 'COVER_LETTER' | 'OTHER';

/** Document envoyé à l'employeur ; `text` : lettre telle qu'envoyée, null pour un fichier. */
export interface SentDocument {
  id: string;
  type: SentDocumentType;
  name: string;
  contentType: string;
  text: string | null;
  addedAt: string;
}

export type MessageKind = 'FOLLOW_UP' | 'THANK_YOU' | 'NEGOTIATE' | 'ACCEPT' | 'DECLINE';

export interface MessageDraft {
  subject: string;
  body: string;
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
  receivedOffer: ReceivedOffer | null;
  createdAt: string;
  updatedAt: string;
}

export interface Tracked extends Omit<TrackedSummary, 'notesCount'> {
  description: string | null;
  skills: string[];
  notes: TrackedNote[];
  coverLetter: string | null;
  adaptedCv: AdaptedCv | null;
  contacts: TrackedContact[];
  documents: SentDocument[];
}

/** Compatibilité du CV avec l'offre (AI-TRACK-03). */
export interface TrackedMatch {
  match: MatchScore;
  /** Compétences de l'offre absentes du CV. */
  missingSkills: string[];
}

export interface TrackerApi {
  /** Lit une offre depuis son lien ou son texte ; 422 si la page ne se lit pas. Rien n'est enregistré. */
  read(source: { url?: string; text?: string }): Promise<ReadOffer>;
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
  /** 422 sans CV analysé. Rien n'est enregistré, comme pour les trois suivants. */
  adaptCv(id: string): Promise<CvAdaptation>;
  /** Vide : rien de suspect n'a été reconnu, sans garantie. */
  warnings(id: string): Promise<OfferWarning[]>;
  draftMessage(id: string, kind: MessageKind, contactId: string | null): Promise<MessageDraft>;
  /** Arguments pour négocier (AI-TRACK-08) ; 422 sans offre reçue. */
  negotiation(id: string): Promise<string[]>;
  saveCv(id: string, cv: AdaptedCv): Promise<Tracked>;
  /** Tout à null : efface l'offre reçue. */
  saveOffer(id: string, offer: ReceivedOffer): Promise<Tracked>;
  addContact(id: string, contact: TrackedContactInput): Promise<Tracked>;
  editContact(id: string, contactId: string, contact: TrackedContactInput): Promise<Tracked>;
  deleteContact(id: string, contactId: string): Promise<Tracked>;
  /** PDF, JPG ou PNG, 5 Mo au plus. */
  addDocument(id: string, type: SentDocumentType, file: File): Promise<Tracked>;
  /** Copie de la lettre enregistrée, telle qu'elle est. */
  addLetterCopy(id: string): Promise<Tracked>;
  downloadDocument(id: string, documentId: string): Promise<Blob>;
  deleteDocument(id: string, documentId: string): Promise<Tracked>;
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
    return (await apiClient.post<ReadOffer>('/ai/external-jobs/read', source)).data;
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
  async adaptCv(id) {
    return (await apiClient.post<CvAdaptation>(`/ai/external-jobs/${id}/cv`)).data;
  },
  async warnings(id) {
    return (await apiClient.post<OfferWarning[]>(`/ai/external-jobs/${id}/warnings`)).data;
  },
  async draftMessage(id, kind, contactId) {
    return (await apiClient.post<MessageDraft>(`/ai/external-jobs/${id}/message`, { kind, contactId })).data;
  },
  async negotiation(id) {
    return (await apiClient.post<{ arguments: string[] }>(`/ai/external-jobs/${id}/negotiation`)).data.arguments;
  },
  async saveCv(id, cv) {
    return (await apiClient.put<Tracked>(`${BASE}/${id}/cv`, cv)).data;
  },
  async saveOffer(id, offer) {
    return (await apiClient.put<Tracked>(`${BASE}/${id}/offer`, offer)).data;
  },
  async addContact(id, contact) {
    return (await apiClient.post<Tracked>(`${BASE}/${id}/contacts`, contact)).data;
  },
  async editContact(id, contactId, contact) {
    return (await apiClient.put<Tracked>(`${BASE}/${id}/contacts/${contactId}`, contact)).data;
  },
  async deleteContact(id, contactId) {
    return (await apiClient.delete<Tracked>(`${BASE}/${id}/contacts/${contactId}`)).data;
  },
  async addDocument(id, type, file) {
    const form = new FormData();
    form.append('type', type);
    form.append('file', file);
    return (await apiClient.post<Tracked>(`${BASE}/${id}/documents`, form)).data;
  },
  async addLetterCopy(id) {
    return (await apiClient.post<Tracked>(`${BASE}/${id}/documents/letter`)).data;
  },
  async downloadDocument(id, documentId) {
    return (await apiClient.get<Blob>(`${BASE}/${id}/documents/${documentId}`, { responseType: 'blob' })).data;
  },
  async deleteDocument(id, documentId) {
    return (await apiClient.delete<Tracked>(`${BASE}/${id}/documents/${documentId}`)).data;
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
