import type { Account, GdprRetention, Role, Session, TokenResponse, TwoFactorSetup, TwoFactorStatus } from '../types';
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
  /** 428 : le compte a une double authentification, renvoyer avec `code` (BE-AUTH-09). */
  login(email: string, password: string, code?: string): Promise<TokenResponse>;
  /** BE-AUTH-07 : fournisseurs configurés. */
  oauthProviders(): Promise<string[]>;
  oauthAuthorization(provider: string, role: Role | null): Promise<{ url: string; state: string }>;
  /** 404 : aucun compte avec cette adresse et connexion lancée sans rôle. */
  oauthCallback(provider: string, code: string, state: string): Promise<TokenResponse>;
  twoFactor(): Promise<TwoFactorStatus>;
  /** Nouveau secret, sans effet avant `enableTwoFactor`. */
  setupTwoFactor(): Promise<TwoFactorSetup>;
  /** Les codes de secours ne sont renvoyés que cette fois. */
  enableTwoFactor(code: string): Promise<{ backupCodes: string[] }>;
  disableTwoFactor(password: string): Promise<void>;
  /** BE-AUTH-10. */
  sessions(): Promise<Session[]>;
  revokeSession(id: string): Promise<void>;
  revokeOtherSessions(): Promise<void>;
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
  async login(email, password, code) {
    return (await apiClient.post<TokenResponse>('/auth/login', { email, password, ...(code && { code }) })).data;
  },
  async oauthProviders() {
    return (await apiClient.get<string[]>('/auth/oauth/providers')).data;
  },
  async oauthAuthorization(provider, role) {
    return (await apiClient.get<{ url: string; state: string }>(`/auth/oauth/${provider}/authorization`, { params: role ? { role } : {} })).data;
  },
  async oauthCallback(provider, code, state) {
    return (await apiClient.post<TokenResponse>(`/auth/oauth/${provider}/callback`, { code, state })).data;
  },
  async twoFactor() {
    return (await apiClient.get<TwoFactorStatus>('/auth/2fa')).data;
  },
  async setupTwoFactor() {
    return (await apiClient.post<TwoFactorSetup>('/auth/2fa/setup')).data;
  },
  async enableTwoFactor(code) {
    return (await apiClient.post<{ backupCodes: string[] }>('/auth/2fa/enable', { code })).data;
  },
  async disableTwoFactor(password) {
    await apiClient.post('/auth/2fa/disable', { password });
  },
  async sessions() {
    return (await apiClient.get<Session[]>('/auth/sessions')).data;
  },
  async revokeSession(id) {
    await apiClient.delete(`/auth/sessions/${id}`);
  },
  async revokeOtherSessions() {
    await apiClient.delete('/auth/sessions');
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
