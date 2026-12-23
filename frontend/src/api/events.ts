import type { EventRegistration, RecruitmentEvent, RecruitmentEventInput } from '../types';
import { apiClient, isMocked } from './client';
import { mockEventsApi } from './mock/events';

export interface EventsApi {
  /** Candidat : événements à venir, le plus proche d'abord (BE-EVT-01). */
  upcoming(): Promise<RecruitmentEvent[]>;
  /** Candidat ; au-delà des places, en liste d'attente. */
  register(id: string): Promise<RecruitmentEvent>;
  /** Candidat ; la place rendue va au premier de la liste d'attente. */
  unregister(id: string): Promise<RecruitmentEvent>;
  /** Recruteur : événements de son entreprise, annulés compris. */
  ofCompany(): Promise<RecruitmentEvent[]>;
  save(id: string | undefined, event: RecruitmentEventInput): Promise<RecruitmentEvent>;
  /** Prévient les inscrits. */
  cancel(id: string): Promise<RecruitmentEvent>;
  registrations(id: string): Promise<EventRegistration[]>;
}

export const httpEventsApi: EventsApi = {
  async upcoming() {
    return (await apiClient.get<RecruitmentEvent[]>('/events')).data;
  },
  async register(id) {
    return (await apiClient.put<RecruitmentEvent>(`/events/${id}/registration`)).data;
  },
  async unregister(id) {
    return (await apiClient.delete<RecruitmentEvent>(`/events/${id}/registration`)).data;
  },
  async ofCompany() {
    return (await apiClient.get<RecruitmentEvent[]>('/events/company')).data;
  },
  async save(id, event) {
    return id
      ? (await apiClient.put<RecruitmentEvent>(`/events/${id}`, event)).data
      : (await apiClient.post<RecruitmentEvent>('/events', event)).data;
  },
  async cancel(id) {
    return (await apiClient.post<RecruitmentEvent>(`/events/${id}/cancellation`)).data;
  },
  async registrations(id) {
    return (await apiClient.get<EventRegistration[]>(`/events/${id}/registrations`)).data;
  },
};

export const eventsApi: EventsApi = isMocked('applications') ? mockEventsApi : httpEventsApi;
