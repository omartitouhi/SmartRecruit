import type { ChecklistItem, MyOfferLetter, OfferTemplate, OfferTerms, Onboarding, OnboardingItem, OnboardingKind, TeamOfferLetter } from '../types';
import { apiClient, isMocked } from './client';
import { mockOffersApi } from './mock/offers';

export interface OfferLetterRequest {
  terms: OfferTerms;
  content: string;
}

export interface OnboardingItemRequest {
  kind: OnboardingKind;
  title: string;
  description: string | null;
  forCandidate: boolean;
  assigneeId: string | null;
  dueOn: string;
}

/** `revision` : version lue par la personne ; 409 si la lettre a changé depuis. */
export interface OffersApi {
  templates(): Promise<OfferTemplate[]>;
  saveTemplate(template: { id?: string; name: string; content: string }): Promise<OfferTemplate>;
  removeTemplate(id: string): Promise<void>;
  /** Propositions de l'entreprise, ou d'une seule candidature, la dernière modifiée d'abord. */
  letters(applicationId?: string): Promise<TeamOfferLetter[]>;
  /** 409 si la candidature n'est pas acceptée ou si une proposition est en cours. */
  create(applicationId: string, request: OfferLetterRequest): Promise<TeamOfferLetter>;
  /** Redevient un brouillon ; le candidat garde sous les yeux la dernière version envoyée. */
  edit(id: string, request: OfferLetterRequest): Promise<TeamOfferLetter>;
  remove(id: string): Promise<void>;
  /** Envoyée au candidat par un propriétaire, soumise à un propriétaire par un membre. */
  submit(id: string, revision: number): Promise<TeamOfferLetter>;
  approve(id: string, revision: number, approved: boolean, message?: string): Promise<TeamOfferLetter>;
  /** L'entreprise garde ses conditions pendant une négociation. */
  reply(id: string, message: string): Promise<TeamOfferLetter>;
  withdraw(id: string, message: string): Promise<TeamOfferLetter>;

  mine(): Promise<MyOfferLetter[]>;
  accept(id: string, revision: number): Promise<MyOfferLetter>;
  decline(id: string, message: string): Promise<MyOfferLetter>;
  negotiate(id: string, revision: number, wish: { message: string; salary: number | null; startDate: string | null }): Promise<MyOfferLetter>;
  sign(id: string, revision: number, fullName: string): Promise<MyOfferLetter>;
  /** Document signé, ou copie marquée comme non signée. */
  pdf(id: string): Promise<Blob>;

  checklist(): Promise<ChecklistItem[]>;
  /** 403 si le recruteur n'est pas propriétaire. */
  saveChecklist(items: ChecklistItem[]): Promise<ChecklistItem[]>;
  onboardings(applicationId?: string): Promise<Onboarding[]>;
  myOnboardings(): Promise<Onboarding[]>;
  addItem(onboardingId: string, item: OnboardingItemRequest): Promise<OnboardingItem>;
  removeItem(itemId: string): Promise<void>;
  complete(itemId: string, done: boolean): Promise<OnboardingItem>;
  /** PDF, JPG ou PNG, 5 Mo au plus. */
  upload(itemId: string, file: File): Promise<OnboardingItem>;
  download(itemId: string): Promise<Blob>;
  review(itemId: string, accepted: boolean, comment?: string): Promise<OnboardingItem>;
}

const LETTERS = '/applications/offer-letters';
const ITEMS = '/applications/onboarding-items';

const act = async <T>(id: string, action: string, body: object) => (await apiClient.post<T>(`${LETTERS}/${id}/${action}`, body)).data;
const blob = async (url: string) => (await apiClient.get<Blob>(url, { responseType: 'blob' })).data;

// application-service — API_CONTRACTS.md §7.17.
export const httpOffersApi: OffersApi = {
  async templates() {
    return (await apiClient.get<OfferTemplate[]>('/applications/offer-templates')).data;
  },
  async saveTemplate({ id, ...body }) {
    return id
      ? (await apiClient.put<OfferTemplate>(`/applications/offer-templates/${id}`, body)).data
      : (await apiClient.post<OfferTemplate>('/applications/offer-templates', body)).data;
  },
  async removeTemplate(id) {
    await apiClient.delete(`/applications/offer-templates/${id}`);
  },
  async letters(applicationId) {
    return (await apiClient.get<TeamOfferLetter[]>(LETTERS, { params: { applicationId } })).data;
  },
  async create(applicationId, request) {
    return (await apiClient.post<TeamOfferLetter>(LETTERS, { applicationId, ...request })).data;
  },
  async edit(id, request) {
    return (await apiClient.put<TeamOfferLetter>(`${LETTERS}/${id}`, request)).data;
  },
  async remove(id) {
    await apiClient.delete(`${LETTERS}/${id}`);
  },
  submit: (id, revision) => act(id, 'submission', { revision }),
  approve: (id, revision, approved, message) => act(id, 'approval', { revision, approved, message }),
  reply: (id, message) => act(id, 'reply', { message }),
  withdraw: (id, message) => act(id, 'withdrawal', { message }),

  async mine() {
    return (await apiClient.get<MyOfferLetter[]>(`${LETTERS}/me`)).data;
  },
  accept: (id, revision) => act(id, 'acceptance', { revision }),
  decline: (id, message) => act(id, 'refusal', { message }),
  negotiate: (id, revision, wish) => act(id, 'negotiation', { revision, ...wish }),
  sign: (id, revision, fullName) => act(id, 'signature', { revision, fullName, consent: true }),
  pdf: (id) => blob(`${LETTERS}/${id}/pdf`),

  async checklist() {
    return (await apiClient.get<ChecklistItem[]>('/applications/onboarding-template')).data;
  },
  async saveChecklist(items) {
    return (await apiClient.put<ChecklistItem[]>('/applications/onboarding-template', { items })).data;
  },
  async onboardings(applicationId) {
    return (await apiClient.get<Onboarding[]>('/applications/onboardings', { params: { applicationId } })).data;
  },
  async myOnboardings() {
    return (await apiClient.get<Onboarding[]>('/applications/onboardings/me')).data;
  },
  async addItem(onboardingId, item) {
    return (await apiClient.post<OnboardingItem>(`/applications/onboardings/${onboardingId}/items`, item)).data;
  },
  async removeItem(itemId) {
    await apiClient.delete(`${ITEMS}/${itemId}`);
  },
  async complete(itemId, done) {
    return (await apiClient.patch<OnboardingItem>(`${ITEMS}/${itemId}`, { done })).data;
  },
  async upload(itemId, file) {
    const form = new FormData();
    form.append('file', file);
    return (await apiClient.post<OnboardingItem>(`${ITEMS}/${itemId}/file`, form)).data;
  },
  download: (itemId) => blob(`${ITEMS}/${itemId}/file`),
  async review(itemId, accepted, comment) {
    return (await apiClient.post<OnboardingItem>(`${ITEMS}/${itemId}/review`, { accepted, comment })).data;
  },
};

export const offersApi: OffersApi = isMocked('applications') ? mockOffersApi : httpOffersApi;
