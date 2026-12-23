import type { ApiKey, Company, JobQuota, SubscriptionPlan, Webhook, WebhookDelivery } from '../types';
import { apiClient, isMocked } from './client';
import { mockSubscriptionApi } from './mock/subscription';

/** Tout est réservé aux propriétaires de l'entreprise, sauf `quota`. */
export interface SubscriptionApi {
  /** BE-SUB-01 : offre de l'entreprise et offres d'emploi en ligne. */
  quota(): Promise<JobQuota>;
  /** Paiement simulé : effet immédiat. */
  changePlan(companyId: string, plan: SubscriptionPlan): Promise<Company>;
  /** BE-API-01. */
  keys(companyId: string): Promise<ApiKey[]>;
  /** `key` n'est renvoyée que cette fois. */
  createKey(companyId: string, name: string): Promise<ApiKey>;
  revokeKey(companyId: string, keyId: string): Promise<void>;
  /** BE-API-02 : 404 sans webhook. */
  webhook(): Promise<Webhook>;
  /** `secret` n'est renvoyé que cette fois. */
  setWebhook(url: string): Promise<Webhook>;
  removeWebhook(): Promise<void>;
  deliveries(): Promise<WebhookDelivery[]>;
}

export const httpSubscriptionApi: SubscriptionApi = {
  async quota() {
    return (await apiClient.get<JobQuota>('/jobs/quota')).data;
  },
  async changePlan(companyId, plan) {
    return (await apiClient.put<Company>(`/users/companies/${companyId}/plan`, { plan })).data;
  },
  async keys(companyId) {
    return (await apiClient.get<ApiKey[]>(`/users/companies/${companyId}/api-keys`)).data;
  },
  async createKey(companyId, name) {
    return (await apiClient.post<ApiKey>(`/users/companies/${companyId}/api-keys`, { name })).data;
  },
  async revokeKey(companyId, keyId) {
    await apiClient.delete(`/users/companies/${companyId}/api-keys/${keyId}`);
  },
  async webhook() {
    return (await apiClient.get<Webhook>('/webhooks/me')).data;
  },
  async setWebhook(url) {
    return (await apiClient.put<Webhook>('/webhooks/me', { url })).data;
  },
  async removeWebhook() {
    await apiClient.delete('/webhooks/me');
  },
  async deliveries() {
    return (await apiClient.get<WebhookDelivery[]>('/webhooks/me/deliveries')).data;
  },
};

// Three services answer; the demo follows the one that owns the plan.
export const subscriptionApi: SubscriptionApi = isMocked('companies') ? mockSubscriptionApi : httpSubscriptionApi;
