import { HttpError } from '../../lib/errors';
import { FREE_ACTIVE_OFFERS } from '../../lib/subscription';
import { isOwner } from '../companies';
import type { SubscriptionApi } from '../subscription';
import { audit, clone, db, delay, now, recruiterCompany, requireRole, save, uuid } from './store';

function mine() {
  const account = requireRole('RECRUITER');
  const company = recruiterCompany(account.id);
  if (!company) throw new HttpError(403, 'Rejoignez d’abord une entreprise.');
  return { account, company };
}

function owned(companyId?: string) {
  const found = mine();
  if (companyId && companyId !== found.company.id) throw new HttpError(403, 'Cette entreprise n’est pas la vôtre.');
  if (!isOwner(found.company, found.account.id)) throw new HttpError(403, 'Réservé aux propriétaires de l’entreprise.');
  return found;
}

const random = () => `${uuid()}${uuid()}`.replaceAll('-', '');

/** Demo: nothing is sent by the webhook and the keys open nothing. */
export const mockSubscriptionApi: SubscriptionApi = {
  async quota() {
    await delay(150);
    const { company } = mine();
    const plan = company.plan ?? 'FREE';
    return {
      plan,
      activeOffers: db.jobs.filter((j) => j.companyId === company.id && j.status === 'PUBLISHED').length,
      limit: plan === 'PREMIUM' ? null : FREE_ACTIVE_OFFERS,
    };
  },
  async changePlan(companyId, plan) {
    await delay();
    const { account, company } = owned(companyId);
    if ((company.plan ?? 'FREE') !== plan) {
      Object.assign(company, { plan, planSince: now() });
      audit('COMPANY_PLAN_CHANGED', 'COMPANY', company.id, account.id);
      save();
    }
    return clone(company);
  },
  async keys(companyId) {
    await delay(150);
    const { company } = owned(companyId);
    return clone(db.apiKeys.filter((k) => k.companyId === company.id).map(({ companyId: _companyId, ...key }) => key));
  },
  async createKey(companyId, name) {
    await delay();
    const { account, company } = owned(companyId);
    if (name.length > 100) throw new HttpError(400, 'Requête invalide', { name: '100 caractères maximum' });
    if (!name.trim()) throw new HttpError(400, 'Requête invalide', { name: 'Le nom est obligatoire' });
    if (db.apiKeys.filter((k) => k.companyId === company.id).length >= 10) throw new HttpError(409, '10 clés au plus : révoquez-en une.');
    const key = `sr_demo_${random().slice(0, 36)}`;
    const stored = { id: uuid(), name: name.trim(), prefix: key.slice(0, 10), createdAt: now(), lastUsedAt: null, key: null };
    db.apiKeys.unshift({ ...stored, companyId: company.id });
    audit('API_KEY_CREATED', 'COMPANY', company.id, account.id);
    save();
    return { ...stored, key };
  },
  async revokeKey(companyId, keyId) {
    await delay();
    const { account, company } = owned(companyId);
    if (!db.apiKeys.some((k) => k.id === keyId && k.companyId === company.id)) throw new HttpError(404, 'Clé introuvable.');
    db.apiKeys = db.apiKeys.filter((k) => k.id !== keyId);
    audit('API_KEY_REVOKED', 'COMPANY', company.id, account.id);
    save();
  },
  async webhook() {
    await delay(150);
    const hook = db.webhooks[owned().company.id];
    if (!hook) throw new HttpError(404, 'Aucun webhook.');
    return clone(hook);
  },
  async setWebhook(url) {
    await delay();
    const { company } = owned();
    if (!/^https:\/\/[^\s/]+\.[^\s/]+/.test(url)) throw new HttpError(400, 'L’adresse doit commencer par https:// et désigner un serveur public.');
    const hook = { url, createdAt: now(), secret: null };
    db.webhooks[company.id] = hook;
    save();
    return { ...hook, secret: `whsec_${random().slice(0, 40)}` };
  },
  async removeWebhook() {
    await delay();
    delete db.webhooks[owned().company.id];
    save();
  },
  async deliveries() {
    await delay(150);
    owned();
    return [];
  },
};
