import type { Account, GdprRetention, Role, TokenResponse } from '../types';
import { apiClient, isMocked, renewAccessToken } from './client';
import { mockAuthApi } from './mock/auth';

export interface RegisterRequest {
  email: string;
  password: string;
  /** ADMIN est refusé par le backend : seuls CANDIDATE et RECRUITER sont auto-attribuables. */
  role: Exclude<Role, 'ADMIN'>;
}

export interface AuthApi {
  register(request: RegisterRequest): Promise<Account>;
  login(email: string, password: string): Promise<TokenResponse>;
  me(): Promise<Account>;
  logout(refreshToken: string): Promise<void>;
  forgotPassword(email: string): Promise<void>;
  resetPassword(token: string, newPassword: string): Promise<void>;
  /** BE-AUTH-08 : 204 ; 400 lien inconnu ; 410 lien expiré, déjà utilisé ou remplacé. */
  verifyEmail(token: string): Promise<void>;
  /** Connecté : pour son propre compte (409 si déjà vérifié). Sinon pour `email`, toujours 202. */
  resendVerification(email?: string): Promise<void>;
  /** Nouveau jeton d'accès (claim `emailVerified` à jour) ; sans effet si la session ne peut pas être renouvelée. */
  refreshSession(): Promise<void>;
  /** BE-SEC-06, ADMIN : durée de conservation des comptes candidats inactifs (403 pour les autres rôles). */
  gdprRetention(): Promise<GdprRetention>;
}

// auth-service — AuthController (BE-AUTH-01 → 06, BE-AUTH-08).
export const httpAuthApi: AuthApi = {
  async register(request) {
    return (await apiClient.post<Account>('/auth/register', request)).data;
  },
  async login(email, password) {
    return (await apiClient.post<TokenResponse>('/auth/login', { email, password })).data;
  },
  async me() {
    return (await apiClient.get<Account>('/auth/me')).data;
  },
  async logout(refreshToken) {
    await apiClient.post('/auth/logout', { refreshToken });
  },
  async forgotPassword(email) {
    await apiClient.post('/auth/forgot-password', { email });
  },
  async resetPassword(token, newPassword) {
    await apiClient.post('/auth/reset-password', { token, newPassword });
  },
  async verifyEmail(token) {
    await apiClient.post('/auth/verify-email', { token });
  },
  async resendVerification(email) {
    await apiClient.post('/auth/verify-email/resend', email ? { email } : {});
  },
  async refreshSession() {
    await renewAccessToken();
  },
  async gdprRetention() {
    return (await apiClient.get<GdprRetention>('/auth/admin/gdpr/retention')).data;
  },
};

export const authApi: AuthApi = isMocked('auth') ? mockAuthApi : httpAuthApi;
