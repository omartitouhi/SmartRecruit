import { apiClient, isMocked } from './client';
import { mockCallNotesApi } from './mock/callNotes';

/** REQUESTED : le candidat n'a pas répondu ; REFUSED : refusées ou arrêtées par lui ; STOPPED : arrêtées par l'entreprise. */
export type CallNotesStatus = 'REQUESTED' | 'AGREED' | 'REFUSED' | 'STOPPED' | 'ERASED';

/** Notes de l'IA pendant un entretien en visio (BE-NOTES-01, API_CONTRACTS.md §7.28). */
export interface CallNotesState {
  /** false : la transcription n'est pas installée, rien n'est proposé. */
  available: boolean;
  /** null : l'entreprise n'a rien demandé. */
  status: CallNotesStatus | null;
  agreedAt: string | null;
  /** Tours d'entretiens où quelque chose a été noté. */
  rounds: number[];
  retentionDays: number;
}

/** Ce qu'une personne a dit d'une traite. */
export interface CallPassage {
  id: string;
  candidate: boolean;
  text: string;
  saidAt: string;
}

/** `passage` : celui dont la citation est tirée, mot pour mot. */
export interface CallQuote {
  text: string;
  passage: string;
}

export interface CallPoint {
  question: string | null;
  /** null : rien d'assez sûr à écrire, la citation suffit. */
  summary: string | null;
  quote: CallQuote;
}

export interface CallDraft {
  points: CallPoint[];
  /** `evidence` vide : le critère ne semble pas avoir été abordé. */
  criteria: { key: string; label: string; evidence: CallQuote[] }[];
  /** Questions du candidat. */
  asked: CallQuote[];
  /** Phrases sur la vie privée, laissées hors du brouillon. */
  leftOut: number;
  engine: string;
  preparedAt: string;
  passages: number;
}

interface CallNotes {
  applicationId: string;
  round: number;
  jobTitle: string | null;
  status: CallNotesStatus;
  agreedAt: string | null;
  deleteAfter: string;
  passages: CallPassage[];
}

export interface TeamCallNotes extends CallNotes {
  /** Le tour en cours : il peut encore être évalué. */
  current: boolean;
  jobId: string;
  candidateId: string;
  draft: CallDraft | null;
  draftPending: boolean;
  /** D'autres paroles ont été notées depuis le brouillon. */
  outdated: boolean;
}

export interface MyCallNotes extends CallNotes {
  points: CallPoint[];
}

export interface CallNotesApi {
  state(applicationId: string): Promise<CallNotesState>;
  /** 409 si le candidat a déjà refusé, 503 sans transcription. */
  request(applicationId: string): Promise<CallNotesState>;
  answer(applicationId: string, agreed: boolean): Promise<CallNotesState>;
  stop(applicationId: string): Promise<CallNotesState>;
  /** `id` choisi ici : un passage envoyé deux fois n'est noté qu'une fois. Le son n'est pas gardé. */
  addPassage(applicationId: string, id: string, secondsAgo: number, wav: Blob): Promise<void>;
  ofApplication(applicationId: string, round?: number): Promise<TeamCallNotes>;
  prepareDraft(applicationId: string, round?: number): Promise<void>;
  mine(): Promise<MyCallNotes[]>;
  /** Efface aussitôt le texte et le brouillon, aussi pour l'entreprise. */
  erase(applicationId: string, round: number): Promise<void>;
}

const base = (applicationId: string) => `/applications/${applicationId}/interview/notes`;

export const httpCallNotesApi: CallNotesApi = {
  async state(applicationId) {
    return (await apiClient.get<CallNotesState>(`${base(applicationId)}/state`)).data;
  },
  async request(applicationId) {
    return (await apiClient.post<CallNotesState>(`${base(applicationId)}/request`)).data;
  },
  async answer(applicationId, agreed) {
    return (await apiClient.put<CallNotesState>(`${base(applicationId)}/consent`, { agreed })).data;
  },
  async stop(applicationId) {
    return (await apiClient.post<CallNotesState>(`${base(applicationId)}/stop`)).data;
  },
  async addPassage(applicationId, id, secondsAgo, wav) {
    // Without a graphics card, a long passage takes a while to be transcribed.
    await apiClient.put(`${base(applicationId)}/passages/${id}`, wav, { params: { secondsAgo }, headers: { 'Content-Type': 'audio/wav' }, timeout: 90_000 });
  },
  async ofApplication(applicationId, round) {
    return (await apiClient.get<TeamCallNotes>(base(applicationId), { params: { round } })).data;
  },
  async prepareDraft(applicationId, round) {
    await apiClient.post(`${base(applicationId)}/draft`, null, { params: { round } });
  },
  async mine() {
    return (await apiClient.get<MyCallNotes[]>('/applications/interview-notes/me')).data;
  },
  async erase(applicationId, round) {
    await apiClient.delete(`${base(applicationId)}/${round}`);
  },
};

export const callNotesApi: CallNotesApi = isMocked('applications') ? mockCallNotesApi : httpCallNotesApi;
