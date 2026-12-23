import type { MessageTemplate, MessageThread, ThreadMessage } from '../types';
import { apiClient, isMocked } from './client';
import { mockMessagesApi } from './mock/messages';

export interface MessagesApi {
  /** Fil d'une candidature (BE-MSG-01), pour le candidat et les membres de l'entreprise (403 sinon). */
  thread(applicationId: string): Promise<MessageThread>;
  /** 409 si la candidature est retirée ou refusée. */
  send(applicationId: string, content: string): Promise<ThreadMessage>;
  /** Modèles de messages de l'entreprise (BE-COMP-04). */
  templates(): Promise<MessageTemplate[]>;
  saveTemplate(template: { id?: string; name: string; content: string }): Promise<MessageTemplate>;
  removeTemplate(id: string): Promise<void>;
}

export const httpMessagesApi: MessagesApi = {
  async thread(applicationId) {
    return (await apiClient.get<MessageThread>(`/applications/${applicationId}/messages`)).data;
  },
  async send(applicationId, content) {
    return (await apiClient.post<ThreadMessage>(`/applications/${applicationId}/messages`, { content })).data;
  },
  async templates() {
    return (await apiClient.get<MessageTemplate[]>('/applications/message-templates')).data;
  },
  async saveTemplate({ id, ...body }) {
    return id
      ? (await apiClient.put<MessageTemplate>(`/applications/message-templates/${id}`, body)).data
      : (await apiClient.post<MessageTemplate>('/applications/message-templates', body)).data;
  },
  async removeTemplate(id) {
    await apiClient.delete(`/applications/message-templates/${id}`);
  },
};

export const messagesApi: MessagesApi = isMocked('applications') ? mockMessagesApi : httpMessagesApi;
