import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAccount } from '../../test/fixtures';
import { mockHttp } from '../../test/http';
import { renderAt } from '../../test/render';
import { CompanyMessagesPage } from '../candidate/CompanyMessagesPage';
import { CampaignsPage } from './CampaignsPage';

const SENT = '/users/talent-campaigns';
const RECEIVED = '/users/candidates/me/company-messages';
const campaign = (over = {}) => ({ id: 'c1', listName: 'Java', tag: null, jobId: 'j1', subject: 'Un poste', message: 'Bonjour {prenom}', sentAt: '2026-12-20T10:00:00Z', recipients: 3, read: 2, interested: 1, declined: 0, ...over });
const person = (id: string, firstName: string) => ({ id, firstName, lastName: 'Test', headline: null, location: 'Tunis', photoUrl: null, skills: [], targetTitles: [], availability: null });
const message = (over = {}) => ({ id: 'm1', companyId: 'co', company: 'Acme', subject: 'Un poste', message: 'Bonjour Amira', jobId: 'j1', sentAt: '2026-12-20T10:00:00Z', readAt: null, reply: null, replyText: null, repliedAt: null, ...over });

let routes: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).map((c) => c.data && JSON.parse(String(c.data)));

beforeEach(() => {
  routes = {
    [`get ${SENT}`]: { data: [campaign()] },
    [`get ${SENT}/c1/recipients`]: {
      data: [
        { id: 'r1', candidate: person('a', 'Alice'), readAt: 'x', reply: 'INTERESTED', replyText: 'Dès janvier', repliedAt: 'x' },
        { id: 'r2', candidate: null, readAt: 'x', reply: 'DECLINED', replyText: null, repliedAt: 'x' },
        { id: 'r3', candidate: person('b', 'Bilel'), readAt: null, reply: null, replyText: null, repliedAt: null },
      ],
    },
    [`get ${SENT}/c2/recipients`]: { data: [] },
    [`post ${SENT}`]: { status: 201, data: { campaign: campaign({ id: 'c2', subject: 'Nouveau poste' }), skipped: 2 } },
    'get /users/talent-lists': { data: [{ id: 'l1', name: 'Java', candidates: 5, tags: ['senior'] }] },
    'get /jobs': { data: { content: [], totalElements: 0, totalPages: 0, page: 0, size: 50 } },
    [`get ${RECEIVED}`]: { data: [message()] },
    [`put ${RECEIVED}/m1/read`]: { status: 204 },
    [`put ${RECEIVED}/m1/reply`]: { status: 204 },
  };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
});
afterEach(() => vi.restoreAllMocks());

const recruiter = (route = '/recruiter/campaigns') => renderAt(<CampaignsPage />, { route, account: makeAccount('RECRUITER') });
const candidate = () => renderAt(<CompanyMessagesPage />, { route: '/candidate/company-messages', account: makeAccount('CANDIDATE') });

describe('messages to the talent pool (FE-CAMP-01)', () => {
  it('shows who answered what', async () => {
    recruiter();
    const detail = within(await screen.findByRole('region', { name: 'Message envoyé' }));
    expect(await detail.findByText('Dès janvier')).toBeInTheDocument();
    expect(detail.getByText('Partant·e')).toBeInTheDocument();
    expect(detail.getByText('Profil masqué')).toBeInTheDocument();
    expect(detail.getByText('Pas encore lu')).toBeInTheDocument();
  });

  it('writes to a list after confirmation and says who was left out', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    recruiter('/recruiter/campaigns?list=l1');
    await screen.findByRole('option', { name: 'Java (5)' });
    await user.click(screen.getByRole('button', { name: 'Envoyer le message' }));
    expect(screen.getByText('Écrivez l’objet et le message.')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Tag'), 'senior');
    await user.type(screen.getByLabelText('Objet'), 'Nouveau poste');
    await user.click(screen.getByRole('button', { name: 'Envoyer le message' }));
    expect(sent('post', SENT)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Envoyer le message' }));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole('heading', { name: 'Nouveau poste' })).toBeInTheDocument();
    expect(sent('post', SENT)[0]).toMatchObject({ listId: 'l1', tag: 'senior', jobId: null, subject: 'Nouveau poste' });
    expect(screen.getByText(/laissés de côté : 2/)).toBeInTheDocument();
  });

  it('sends the recruiter to the talent search when the pool is empty', async () => {
    const user = userEvent.setup();
    routes[`get ${SENT}`] = { data: [] };
    routes['get /users/talent-lists'] = { data: [] };
    recruiter();
    expect(await screen.findByText('Aucun message envoyé')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Écrire un message' }));
    expect(await screen.findByText('Votre vivier est vide')).toBeInTheDocument();
  });
});

describe('messages from companies (FE-CAMP-02)', () => {
  it('is read when opened, answered, and the answer can change', async () => {
    const user = userEvent.setup();
    candidate();
    await user.click(await screen.findByRole('button', { name: /Un poste/ }));
    await waitFor(() => expect(sent('put', `${RECEIVED}/m1/read`)).toHaveLength(1));
    await user.type(screen.getByLabelText('Un mot pour l’entreprise (facultatif)'), 'Oui');
    await user.click(screen.getByRole('button', { name: 'Je suis partant·e' }));
    expect(await screen.findByText('Vous êtes partant·e')).toBeInTheDocument();
    expect(sent('put', `${RECEIVED}/m1/reply`)).toEqual([{ reply: 'INTERESTED', text: 'Oui' }]);
    routes[`put ${RECEIVED}/m1/reply`] = { status: 503 };
    await user.click(screen.getByRole('button', { name: 'Changer ma réponse' }));
    await user.click(screen.getByRole('button', { name: 'Pas pour moi' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Vous êtes partant·e')).toBeInTheDocument();
  });

  it('explains how to receive messages', async () => {
    routes[`get ${RECEIVED}`] = { data: [] };
    candidate();
    expect(await screen.findByText('Aucun message pour l’instant')).toBeInTheDocument();
  });
});
