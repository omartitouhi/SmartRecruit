import { HttpError } from '../../lib/errors';
import type { Session } from '../../types';
import type { AuthApi } from '../auth';
import { tokenStore } from '../client';
import { db, save, delay, now, uuid, currentAccount, requireRole } from './store';

const VERIFICATION_TTL_MS = 24 * 3600 * 1000;

/** « Envoie » un lien de vérification (BE-AUTH-08) : les précédents sont invalidés, le dernier reste lisible en démo. */
function issueVerification(accountId: string) {
  const stamp = now();
  db.emailVerifications.forEach((v) => {
    if (v.accountId === accountId && !v.usedAt) v.usedAt = stamp;
  });
  db.emailVerifications.push({
    token: uuid().replace(/-/g, ''),
    accountId,
    expiresAt: new Date(Date.now() + VERIFICATION_TTL_MS).toISOString(),
    usedAt: null,
  });
  save();
}

/** Mode démo uniquement : pas de vraie boîte mail, l'interface affiche le lien qui aurait été envoyé. */
export function mockVerificationLink(accountId: string): string | null {
  const pending = db.emailVerifications.filter((v) => v.accountId === accountId && !v.usedAt);
  const last = pending[pending.length - 1];
  return last ? `/verify-email?token=${last.token}` : null;
}

/** Démo : aucun secret n'est vérifié, tout code à six chiffres est accepté. */
const DEMO_CODE = /^\d{6}$/;
const normalizeCode = (code: string) => code.replace(/[\s-]/g, '').toUpperCase();
const base32 = (length: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(length)), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[b % 32]).join('');

/** Démo : un second appareil fictif, jusqu'à sa déconnexion ou au rechargement. */
let otherSessions: Session[] = [
  {
    id: 'demo-phone',
    userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36',
    ip: '41.226.12.x',
    startedAt: '2026-10-12T08:20:00Z',
    lastSeenAt: '2026-10-14T19:05:00Z',
    current: false,
  },
];
const signedInAt = now();

export const mockAuthApi: AuthApi = {
  async register({ email, password, role }) {
    await delay();
    const fieldErrors: Record<string, string> = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fieldErrors.email = 'L’email n’est pas valide';
    if (password.length < 8 || password.length > 72) {
      fieldErrors.password = 'Le mot de passe doit contenir entre 8 et 72 caractères';
    }
    if (Object.keys(fieldErrors).length) throw new HttpError(400, 'Requête invalide', fieldErrors);
    if (db.accounts.some((a) => a.email.toLowerCase() === email.toLowerCase())) {
      throw new HttpError(409, 'Un compte existe déjà avec cet email.');
    }
    const stamp = now();
    const account = {
      id: uuid(),
      email,
      role,
      status: 'ACTIVE' as const,
      emailVerified: false,
      createdAt: stamp,
      updatedAt: stamp,
      password,
    };
    db.accounts.push(account);
    issueVerification(account.id);
    const { password: _p, ...publicAccount } = account;
    void _p;
    return publicAccount;
  },

  async login(email, password, code) {
    await delay();
    const account = db.accounts.find((a) => a.email.toLowerCase() === email.trim().toLowerCase());
    if (!account || account.password !== password || account.status !== 'ACTIVE') {
      throw new HttpError(401, 'Email ou mot de passe incorrect.');
    }
    const second = db.twoFactor[account.id];
    if (second?.enabled) {
      if (!code) throw new HttpError(428, 'Code de vérification requis');
      const entered = normalizeCode(code);
      const backup = second.backupCodes.findIndex((c) => normalizeCode(c) === entered);
      if (backup >= 0) second.backupCodes.splice(backup, 1);
      else if (!DEMO_CODE.test(entered)) throw new HttpError(401, 'Code de vérification incorrect');
      save();
    }
    return { accessToken: `mock.${account.id}`, refreshToken: `mock-refresh.${uuid()}`, tokenType: 'Bearer', expiresIn: 3600 };
  },

  async me() {
    await delay(120);
    return currentAccount();
  },

  async logout() {
    await delay(80);
  },

  async forgotPassword() {
    await delay();
  },

  async resetPassword(token, newPassword) {
    await delay();
    if (newPassword.length < 8 || newPassword.length > 72) {
      throw new HttpError(400, 'Requête invalide', { newPassword: 'Le mot de passe doit contenir entre 8 et 72 caractères' });
    }
    if (!token) throw new HttpError(400, 'Lien de réinitialisation invalide ou expiré.');
  },

  async verifyEmail(token) {
    await delay();
    const verification = db.emailVerifications.find((v) => v.token === token.trim());
    if (!verification) throw new HttpError(400, 'Lien de vérification invalide');
    if (verification.usedAt) {
      throw new HttpError(410, 'Ce lien de vérification a déjà été utilisé ou remplacé par un lien plus récent.');
    }
    if (Date.parse(verification.expiresAt) <= Date.now()) {
      throw new HttpError(410, 'Ce lien de vérification a expiré. Demandez-en un nouveau.');
    }
    const account = db.accounts.find((a) => a.id === verification.accountId && a.status === 'ACTIVE');
    if (!account) throw new HttpError(400, 'Lien de vérification invalide');
    verification.usedAt = now();
    account.emailVerified = true;
    save();
  },

  async resendVerification(email) {
    await delay();
    if (tokenStore.access) {
      const account = currentAccount();
      if (account.emailVerified !== false) throw new HttpError(409, 'Votre adresse e-mail est déjà vérifiée');
      issueVerification(account.id);
      return;
    }
    if (!email) throw new HttpError(400, 'L’email est obligatoire');
    const account = db.accounts.find(
      (a) => a.email.toLowerCase() === email.trim().toLowerCase() && a.status === 'ACTIVE' && a.emailVerified === false,
    );
    if (account) issueVerification(account.id);
  },

  async oauthProviders() {
    return [];
  },
  async oauthAuthorization() {
    throw new HttpError(503, 'Cette connexion n’est pas configurée.');
  },
  async oauthCallback() {
    throw new HttpError(503, 'Cette connexion n’est pas configurée.');
  },
  async twoFactor() {
    await delay(120);
    const second = db.twoFactor[currentAccount().id];
    return { enabled: Boolean(second?.enabled), backupCodesLeft: second?.enabled ? second.backupCodes.length : 0 };
  },
  async setupTwoFactor() {
    await delay();
    const account = currentAccount();
    if (db.twoFactor[account.id]?.enabled) throw new HttpError(409, 'La double authentification est déjà active.');
    const secret = base32(32);
    db.twoFactor[account.id] = { enabled: false, backupCodes: [] };
    save();
    return { secret, otpauthUrl: `otpauth://totp/${encodeURIComponent(`SmartRecruit:${account.email}`)}?secret=${secret}&issuer=SmartRecruit` };
  },
  async enableTwoFactor(code) {
    await delay();
    const account = currentAccount();
    const second = db.twoFactor[account.id];
    if (second?.enabled) throw new HttpError(409, 'La double authentification est déjà active.');
    if (!second) throw new HttpError(409, 'Commencez par ajouter le compte à votre application.');
    if (!DEMO_CODE.test(normalizeCode(code))) throw new HttpError(400, 'Code incorrect : vérifiez l’heure de votre téléphone et réessayez.');
    const backupCodes = Array.from({ length: 10 }, () => `${base32(5)}-${base32(5)}`);
    db.twoFactor[account.id] = { enabled: true, backupCodes };
    save();
    return { backupCodes: [...backupCodes] };
  },
  async disableTwoFactor(password) {
    await delay();
    const { id } = currentAccount();
    if (db.accounts.find((a) => a.id === id)?.password !== password) throw new HttpError(400, 'Mot de passe incorrect.');
    delete db.twoFactor[id];
    save();
  },
  async sessions() {
    await delay();
    currentAccount();
    return [{ id: 'demo-current', userAgent: navigator.userAgent, ip: null, startedAt: signedInAt, lastSeenAt: now(), current: true }, ...otherSessions];
  },
  async revokeSession(id) {
    await delay();
    currentAccount();
    if (!otherSessions.some((s) => s.id === id)) throw new HttpError(404, 'Session introuvable.');
    otherSessions = otherSessions.filter((s) => s.id !== id);
  },
  async revokeOtherSessions() {
    await delay();
    currentAccount();
    otherSessions = [];
  },

  async refreshSession() {
    // Les jetons de démo ne portent aucun claim : `me()` relit directement l'état du compte.
  },
  async gdprRetention() {
    await delay();
    requireRole('ADMIN');
    // Valeurs par défaut d'auth-service (GDPR_RETENTION_MONTHS, GDPR_PURGE_CRON, GDPR_PURGE_ENABLED).
    return { retentionMonths: 24, warningMonths: 23, noticeDays: 30, purgeEnabled: true, purgeCron: '0 30 3 * * *' };
  },
};
