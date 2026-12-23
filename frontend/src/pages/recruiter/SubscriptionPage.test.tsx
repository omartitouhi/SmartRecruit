import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAccount, makeCompany } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { ApiKey, Webhook, WebhookDelivery } from '../../types';
import { SubscriptionPage } from './SubscriptionPage';

const makeKey = (overrides: Partial<ApiKey> = {}): ApiKey => ({
  id: 'key-1', name: 'ATS', prefix: 'sr_abc', createdAt: '2026-10-01T09:00:00Z', lastUsedAt: null, key: null, ...overrides,
});
const makeHook = (overrides: Partial<Webhook> = {}): Webhook => ({ url: 'https://ats.tn/hook', createdAt: '2026-10-01T09:00:00Z', secret: null, ...overrides });
const makeDelivery = (overrides: Partial<WebhookDelivery>): WebhookDelivery => ({
  id: 'd1', event: 'application.received', status: 'DELIVERED', attempts: 1, lastResult: 'HTTP 200', createdAt: '2026-10-02T09:00:00Z', ...overrides,
});

type Reply = { status?: number; data?: unknown };
const KEYS = '/users/companies/company-1/api-keys';
const PLAN = '/users/companies/company-1/plan';
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = () => renderAt(<SubscriptionPage />, { route: '/recruiter/subscription', account: makeAccount('RECRUITER') });
const region = async (name: string | RegExp) => within(await screen.findByRole('region', { name }));

beforeEach(() => {
  routes = {
    'get /users/companies/me': { data: makeCompany() },
    'get /jobs/quota': { data: { plan: 'FREE', activeOffers: 2, limit: 3 } },
    [`get ${KEYS}`]: { data: [] },
    'get /webhooks/me/deliveries': { data: [] },
  };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('access to the subscription page', () => {
  it('is reserved to the owners of the company', async () => {
    routes['get /users/companies/me'] = { data: makeCompany({ members: ['recruiter-id', 'boss'], owners: ['boss'] }) };
    show();
    expect(await screen.findByText('Réservé aux propriétaires')).toBeInTheDocument();
    expect(sent('get', KEYS)).toHaveLength(0);
  });

  it('asks for a company first, and retries a failed load', async () => {
    routes['get /users/companies/me'] = { status: 503 };
    show();
    await screen.findByText('Service indisponible');
    delete routes['get /users/companies/me'];
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Présentez d’abord votre entreprise')).toBeInTheDocument();
  });
});

describe('plan (FE-SUB-01)', () => {
  it('shows the usage of the free plan and moves to Premium', async () => {
    routes[`put ${PLAN}`] = { data: makeCompany({ plan: 'PREMIUM', planSince: '2026-10-10T09:00:00Z' }) };
    show();
    const plan = await region('Offre Gratuite');
    expect(await plan.findByText('2 / 3 offres en ligne.')).toBeInTheDocument();
    expect(plan.getByRole('columnheader', { name: 'Gratuite Actuelle' })).toBeInTheDocument();
    routes['get /jobs/quota'] = { data: { plan: 'PREMIUM', activeOffers: 2, limit: null } };
    fireEvent.click(plan.getByRole('button', { name: 'Passer à Premium' }));

    const premium = await region('Offre Premium');
    expect(sentBody(sent('put', PLAN)[0])).toEqual({ plan: 'PREMIUM' });
    expect(window.confirm).not.toHaveBeenCalled();
    expect(await premium.findByText('2 offres en ligne, sans limite.')).toBeInTheDocument();
    expect(premium.getByText(/Depuis le 10 octobre 2026/)).toBeInTheDocument();
    expect(screen.getByText('Vous êtes passé à l’offre Premium.')).toBeInTheDocument();
  });

  it('confirms the return to the free plan and shows a refusal', async () => {
    routes['get /users/companies/me'] = { data: makeCompany({ plan: 'PREMIUM' }) };
    routes[`put ${PLAN}`] = { status: 503, data: { message: 'Paiement indisponible.' } };
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    show();
    const back = await screen.findByRole('button', { name: 'Revenir à l’offre gratuite' });
    fireEvent.click(back);
    expect(sent('put', PLAN)).toHaveLength(0);
    fireEvent.click(back);
    expect(await screen.findByText('Paiement indisponible.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Offre Premium' })).toBeInTheDocument();
  });

  it('retries the usage alone', async () => {
    routes['get /jobs/quota'] = { status: 503 };
    show();
    const plan = await region('Offre Gratuite');
    await plan.findByText('Service indisponible');
    routes['get /jobs/quota'] = { data: { plan: 'FREE', activeOffers: 0, limit: 3 } };
    fireEvent.click(plan.getByRole('button', { name: 'Réessayer' }));
    expect(await plan.findByText('0 / 3 offres en ligne.')).toBeInTheDocument();
  });
});

describe('API keys (BE-API-01)', () => {
  it('requires a name, then shows the new key once', async () => {
    routes[`post ${KEYS}`] = { data: makeKey({ key: 'sr_abc_secret' }) };
    show();
    const keys = await region('Clés d’API');
    expect(await keys.findByText('Aucune clé.')).toBeInTheDocument();
    fireEvent.click(keys.getByRole('button', { name: 'Créer une clé' }));
    expect(keys.getByText('Nommez la clé, par exemple « ATS ».')).toBeInTheDocument();
    expect(sent('post', KEYS)).toHaveLength(0);

    fireEvent.change(keys.getByLabelText('Nom de la nouvelle clé'), { target: { value: ' ATS ' } });
    fireEvent.click(keys.getByRole('button', { name: 'Créer une clé' }));
    expect(await keys.findByLabelText('Clé ATS')).toHaveValue('sr_abc_secret');
    expect(sentBody(sent('post', KEYS)[0])).toEqual({ name: 'ATS' });
    expect(keys.getByRole('listitem')).toHaveTextContent('jamais utilisée');
    expect(keys.getByLabelText('Nom de la nouvelle clé')).toHaveValue('');

    // Revoking the key just created also removes its value from the screen.
    routes[`delete ${KEYS}/key-1`] = {};
    fireEvent.click(keys.getByRole('button', { name: 'Révoquer ATS' }));
    await waitFor(() => expect(keys.queryByLabelText('Clé ATS')).not.toBeInTheDocument());
    expect(keys.getByText('Aucune clé.')).toBeInTheDocument();
  });

  it('shows the last use, and keeps a key whose revocation is declined or refused', async () => {
    routes[`get ${KEYS}`] = { data: [makeKey({ lastUsedAt: '2026-10-05T09:00:00Z' })] };
    routes[`delete ${KEYS}/key-1`] = { status: 403 };
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    show();
    const revoke = await screen.findByRole('button', { name: 'Révoquer ATS' });
    expect(screen.getByText(/utilisée le/)).toBeInTheDocument();
    fireEvent.click(revoke);
    expect(sent('delete', `${KEYS}/key-1`)).toHaveLength(0);
    fireEvent.click(revoke);
    expect(await screen.findByText('Vous n’avez pas accès à cette ressource.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nom de la nouvelle clé')).toBeValid(); // not an error of this field
    expect(screen.getByText('ATS')).toBeInTheDocument();
  });

  it('shows a refused creation, and retries a failed list', async () => {
    routes[`get ${KEYS}`] = { status: 503 };
    routes[`post ${KEYS}`] = { status: 409, data: { message: 'Dix clés au plus.' } };
    show();
    const keys = await region('Clés d’API');
    await keys.findByText('Service indisponible');
    fireEvent.change(keys.getByLabelText('Nom de la nouvelle clé'), { target: { value: 'BI' } });
    fireEvent.click(keys.getByRole('button', { name: 'Créer une clé' }));
    expect(await keys.findByText('Dix clés au plus.')).toBeInTheDocument();
    routes[`get ${KEYS}`] = { data: [makeKey()] };
    fireEvent.click(keys.getByRole('button', { name: 'Réessayer' }));
    expect(await keys.findByText('ATS')).toBeInTheDocument();
  });
});

describe('webhook (BE-API-02)', () => {
  it('accepts only an https address, then shows the signing key once', async () => {
    routes['put /webhooks/me'] = { data: makeHook({ secret: 'whsec_1' }) };
    show();
    const hook = await region('Webhook');
    const address = await hook.findByLabelText('Adresse à appeler');
    fireEvent.change(address, { target: { value: 'http://ats.tn' } });
    fireEvent.click(hook.getByRole('button', { name: 'Enregistrer' }));
    expect(hook.getByText('L’adresse doit commencer par https://')).toBeInTheDocument();
    expect(sent('put', '/webhooks/me')).toHaveLength(0);

    fireEvent.change(address, { target: { value: ' https://ats.tn/hook ' } });
    fireEvent.click(hook.getByRole('button', { name: 'Enregistrer' }));
    expect(await hook.findByLabelText('Clé de signature du webhook')).toHaveValue('whsec_1');
    expect(sentBody(sent('put', '/webhooks/me')[0])).toEqual({ url: 'https://ats.tn/hook' });
    expect(hook.getByText('https://ats.tn/hook')).toBeInTheDocument();
    expect(hook.getByLabelText('Remplacer l’adresse')).toHaveValue('');
  });

  it('lists the last deliveries and removes the webhook with its history', async () => {
    routes['get /webhooks/me'] = { data: makeHook() };
    routes['delete /webhooks/me'] = {};
    routes['get /webhooks/me/deliveries'] = {
      data: [
        makeDelivery({}),
        makeDelivery({ id: 'd2', event: 'application.status_changed', status: 'FAILED', attempts: 5, lastResult: 'HTTP 500' }),
        makeDelivery({ id: 'd3', status: 'PENDING', attempts: 0, lastResult: null }),
      ],
    };
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    show();
    const rows = within(await screen.findByRole('table', { name: 'Derniers envois' })).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent(/Nouvelle candidature.*Reçu.*HTTP 200$/);
    expect(rows[1]).toHaveTextContent(/Changement de statut.*Échec.*HTTP 500 · 5 essais/);
    expect(rows[2]).toHaveTextContent('En attente');

    const remove = screen.getByRole('button', { name: 'Supprimer' });
    fireEvent.click(remove);
    expect(sent('delete', '/webhooks/me')).toHaveLength(0);
    fireEvent.click(remove);
    expect(await screen.findByText('Webhook supprimé.')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Derniers envois' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Adresse à appeler')).toBeInTheDocument();
  });

  it('shows a refused removal next to the webhook, not under the address field', async () => {
    routes['get /webhooks/me'] = { data: makeHook() };
    routes['delete /webhooks/me'] = { status: 403 };
    show();
    const hook = await region('Webhook');
    fireEvent.click(await hook.findByRole('button', { name: 'Supprimer' }));
    expect(await hook.findByRole('alert')).toHaveTextContent('Vous n’avez pas accès à cette ressource.');
    expect(hook.getByLabelText('Remplacer l’adresse')).toBeValid();
  });

  it('shows a refused address, and an error other than "no webhook" with a retry', async () => {
    routes['get /webhooks/me'] = { status: 503 };
    routes['put /webhooks/me'] = { status: 400, data: { message: 'Adresse interne refusée.' } };
    show();
    const hook = await region('Webhook');
    await hook.findByText('Service indisponible');
    delete routes['get /webhooks/me'];
    fireEvent.click(hook.getByRole('button', { name: 'Réessayer' }));
    fireEvent.change(await hook.findByLabelText('Adresse à appeler'), { target: { value: 'https://10.0.0.1' } });
    fireEvent.click(hook.getByRole('button', { name: 'Enregistrer' }));
    expect(await hook.findByText('Adresse interne refusée.')).toBeInTheDocument();
  });
});
