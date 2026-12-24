import { apiClient } from './client';

export interface AppNotification {
  id: string;
  type: string;
  message: string;
  /** Frontend path to open, e.g. /candidate/applications. */
  link: string | null;
  read: boolean;
  createdAt: string;
}

export interface NotificationPage {
  content: AppNotification[];
  unreadCount: number;
  totalElements: number;
}

/** BE-NOTIF-01. Always served by the backend: there is no mock module for notifications. */
export const notificationsApi = {
  async list(size = 10): Promise<NotificationPage> {
    return (await apiClient.get<NotificationPage>('/notifications', { params: { size } })).data;
  },
  async markRead(id: string): Promise<void> {
    await apiClient.patch(`/notifications/${id}/read`);
  },
  async readAll(): Promise<void> {
    await apiClient.post('/notifications/read-all');
  },
  /** BE-NOTIF-03: null when the server has no push keys. */
  async pushKey(): Promise<string | null> {
    return (await apiClient.get<{ publicKey: string | null }>('/notifications/push')).data.publicKey;
  },
  async subscribePush(subscription: { endpoint: string; p256dh: string; auth: string }): Promise<void> {
    await apiClient.post('/notifications/push', subscription);
  },
};
