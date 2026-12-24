import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAccount, makeCompany, makeJob, page } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import { RecruiterJobsPage } from './RecruiterJobsPage';

const draft = makeJob({ id: 'draft', title: 'Comptable', status: 'DRAFT', publishedAt: null });
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = () => renderAt(<RecruiterJobsPage />, { route: '/recruiter/jobs', account: makeAccount('RECRUITER') });
const row = async (title: string) => within((await screen.findByRole('link', { name: title })).closest('tr')!);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  routes = {
    'get /users/companies/me': { data: makeCompany() },
    'get /jobs': { data: page([makeJob(), draft]) },
  };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('state of each offer', () => {
  it('shows approvals, schedules, refusals and moderation', async () => {
    routes['get /users/companies/me'] = { data: makeCompany({ jobApprovalRequired: true }) };
    routes['get /jobs'] = {
      data: page([
        makeJob({ workMode: 'HYBRID', positions: 3, salaryMin: 2000, salaryMax: 3000, applicationDeadline: new Date().toISOString().slice(0, 10) }),
        { ...draft, id: 'waiting', title: 'En attente', pendingApproval: true },
        { ...draft, id: 'planned', title: 'Prévue', publishAt: '2099-01-10T09:00:00Z' },
        { ...draft, id: 'refused', title: 'Refusée', approvalRefusal: 'Précisez le salaire.' },
        makeJob({ id: 'moderated', title: 'Retirée', status: 'MODERATED', moderationReason: 'Contenu trompeur' }),
      ]),
    };
    show();
    const online = await row('Développeur backend');
    expect(online.getByText(/Tunis · CDI · .* · 3 postes/)).toBeInTheDocument();
    expect(online.getByText(/2.000.*3.000/)).toBeInTheDocument();
    const waiting = await row('En attente');
    expect(waiting.getByText('En attente de validation')).toBeInTheDocument();
    expect(waiting.queryByRole('button', { name: 'Publier' })).not.toBeInTheDocument();
    expect((await row('Prévue')).getByText('Programmée')).toBeInTheDocument();
    expect((await row('Refusée')).getByText('À revoir : Précisez le salaire.')).toBeInTheDocument();
    const moderated = await row('Retirée');
    expect(moderated.getByText('Motif : Contenu trompeur')).toBeInTheDocument();
    expect(moderated.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Offres à valider' })).toHaveAttribute('href', '/recruiter/approvals');
  });

  it('says when a publication goes to an owner, and links a full free plan to the subscription', async () => {
    routes['patch /jobs/draft/status'] = { status: 402, data: { message: 'Trois offres au plus.' } };
    show();
    await row('Comptable');
    click('Publier');
    expect(await screen.findByRole('link', { name: 'Voir l’abonnement' })).toBeInTheDocument();
    routes['patch /jobs/draft/status'] = { data: { ...draft, pendingApproval: true } };
    click('Publier');
    expect(await screen.findByText('Offre envoyée pour validation à un propriétaire.')).toBeInTheDocument();
    expect(sentBody(sent('patch', '/jobs/draft/status')[1])).toEqual({ status: 'PUBLISHED' });
    expect(screen.queryByRole('link', { name: 'Voir l’abonnement' })).not.toBeInTheDocument();
  });

  it('shows a risky wording before a draft is published, and goes on when the check does not answer (FE-JOB-10)', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    routes['post /ai/job-analysis/bias'] = {
      data: { findings: [{ category: 'AGE', excerpt: 'jeune', start: 0, end: 5, suggestion: 'Décrivez l’expérience attendue.' }] },
    };
    routes['patch /jobs/draft/status'] = { data: { ...draft, status: 'PUBLISHED' } };
    show();
    await row('Comptable');
    click('Publier');
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.stringContaining('« jeune ». Décrivez l’expérience attendue.')));
    expect(sent('patch', '/jobs/draft/status')).toHaveLength(0);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publier' })).toBeEnabled());
    routes['post /ai/job-analysis/bias'] = { status: 503 };
    confirm.mockClear();
    click('Publier');
    await waitFor(() => expect(sent('patch', '/jobs/draft/status')).toHaveLength(1));
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('retries the company', async () => {
    routes['get /users/companies/me'] = { status: 503 };
    show();
    await screen.findByText('Service indisponible');
    routes['get /users/companies/me'] = { data: makeCompany() };
    click('Réessayer');
    expect(await screen.findByRole('heading', { name: 'Mes offres' })).toBeInTheDocument();
  });
});

describe('saving an offer as a template (FE-JOB-15)', () => {
  it('asks for a name, proposes the title and sends the trimmed one', async () => {
    const prompt = vi.spyOn(window, 'prompt').mockReturnValueOnce(null).mockReturnValueOnce('  Backend type ');
    routes['post /jobs/job-1/template'] = { data: {} };
    show();
    await row('Développeur backend');
    click('Enregistrer l’offre Développeur backend comme modèle');
    expect(prompt).toHaveBeenCalledWith('Nom du modèle', 'Développeur backend');
    expect(sent('post', '/jobs/job-1/template')).toHaveLength(0);
    click('Enregistrer l’offre Développeur backend comme modèle');
    expect(await screen.findByText('Modèle « Backend type » enregistré : choisissez-le en publiant une offre.')).toBeInTheDocument();
    expect(sentBody(sent('post', '/jobs/job-1/template')[0])).toEqual({ name: 'Backend type' });
  });

  it('shows a refused template', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue('Backend');
    routes['post /jobs/job-1/template'] = { status: 409, data: { message: 'Ce modèle existe déjà.' } };
    show();
    await row('Développeur backend');
    click('Enregistrer l’offre Développeur backend comme modèle');
    expect(await screen.findByText('Ce modèle existe déjà.')).toBeInTheDocument();
  });
});

describe('copying and deleting', () => {
  it('shows a refused copy and a refused deletion, and keeps the list', async () => {
    routes['post /jobs/job-1/duplicate'] = { status: 503, data: { message: 'Copie impossible.' } };
    routes['delete /jobs/draft'] = { status: 409, data: { message: 'Ce brouillon est publié.' } };
    show();
    await row('Comptable');
    click('Dupliquer l’offre Développeur backend');
    expect(await screen.findByText('Copie impossible.')).toBeInTheDocument();
    click('Supprimer le brouillon Comptable');
    expect(await screen.findByText('Ce brouillon est publié.')).toBeInTheDocument();
    expect(screen.getByText(/· 2 offres/)).toBeInTheDocument();
  });

  it('deletes a draft only once confirmed', async () => {
    routes['delete /jobs/draft'] = {};
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    show();
    await row('Comptable');
    click('Supprimer le brouillon Comptable');
    expect(sent('delete', '/jobs/draft')).toHaveLength(0);
    click('Supprimer le brouillon Comptable');
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Comptable' })).not.toBeInTheDocument());
    expect(screen.getByText(/· 1 offre$/)).toBeInTheDocument();
  });
});
