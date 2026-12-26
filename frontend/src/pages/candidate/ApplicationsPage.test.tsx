import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAccount, makeApplication, makeJob } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { Application, Interview, MyTest } from '../../types';
import { ApplicationsPage } from './ApplicationsPage';

let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const have = (...applications: Application[]) => (replies['get /applications/me'] = { data: applications });
const show = (route = '/candidate/applications') => renderAt(<ApplicationsPage />, { route, account: makeAccount('CANDIDATE', { id: 'candidate-id' }) });
const detail = async () => within(await screen.findByRole('complementary', { name: 'Détail de la candidature' }));
const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const interview = (overrides: Partial<Interview>): Interview => ({ scheduledAt: null, durationMinutes: 45, mode: 'PHONE', location: null, ...overrides });

beforeEach(() => {
  replies = {
    'get /applications/reviews/me': { data: [] },
    'get /applications/human-reviews/me': { data: [] },
    'get /applications/references/me': { data: [] },
    'get /applications/interview-notes/me': { data: [] },
    'get /applications/offer-letters/me': { data: [] },
    'get /applications/ai-interviews/me': { data: [] },
    'get /jobs/tests/me': { data: [] },
    'get /jobs/job-1': { data: makeJob() },
    'get /jobs/job-2': { data: makeJob({ id: 'job-2', title: 'Data engineer', companyName: null }) },
    'get /applications/app-1/messages': { data: { open: true, messages: [] } },
    'get /applications/app-2/messages': { data: { open: false, messages: [] } },
  };
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`]);
});
afterEach(() => vi.useRealTimers());

describe('my applications: actions and states', () => {
  it('offers a retry when the applications cannot be loaded', async () => {
    replies['get /applications/me'] = { status: 503 };
    show();
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    have(makeApplication());
    fireEvent.click(retry);
    expect((await detail()).getByText('Développeur backend')).toBeInTheDocument();
  });

  it('opens the application of the link, and another one with the keyboard', async () => {
    have(makeApplication(), makeApplication({ id: 'app-2', jobId: 'job-2' }));
    show('/candidate/applications?id=app-2');
    expect((await detail()).getByText('Data engineer')).toBeInTheDocument();
    expect(screen.getByText('Entreprise · Tunis')).toBeInTheDocument();
    const row = screen.getAllByRole('row')[1];
    fireEvent.keyDown(row, { key: 'Tab' });
    expect((await detail()).getByText('Data engineer')).toBeInTheDocument();
    fireEvent.keyDown(row, { key: 'Enter' });
    await waitFor(async () => expect((await detail()).getByText('Développeur backend')).toBeInTheDocument());
    expect(row).toHaveAttribute('aria-selected', 'true');
  });

  it('refreshes quietly until the score has arrived', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    have(makeApplication({ matchScore: null }));
    show();
    await screen.findByText(/Le score est en cours de calcul/);
    const tick = () => act(() => vi.advanceTimersByTimeAsync(4000));

    replies['get /applications/me'] = { status: 503 };
    await tick();
    expect(screen.getByText(/Le score est en cours de calcul/)).toBeInTheDocument();
    have();
    await tick();
    expect(screen.getByText(/Le score est en cours de calcul/)).toBeInTheDocument();
    have(makeApplication());
    await tick();
    expect(await screen.findByText('72,5', { selector: '.serif' })).toBeInTheDocument();
    const before = sent('get', '/applications/me').length;
    await tick();
    expect(sent('get', '/applications/me')).toHaveLength(before);
  });

  it('confirms a slot, or shows why it cannot', async () => {
    const proposed = makeApplication({ status: 'INTERVIEW', interview: interview({ status: 'PROPOSED', slots: [{ id: 's1', startsAt: future(2) }] }) });
    have(proposed);
    replies['post /applications/app-1/interview/confirm'] = { status: 409, data: { message: 'Créneau déjà pris.' } };
    show();
    const panel = await detail();
    fireEvent.click(panel.getByRole('radio'));
    fireEvent.click(panel.getByRole('button', { name: 'Confirmer ce créneau' }));
    expect(await panel.findByText('Créneau déjà pris.')).toBeInTheDocument();
    replies['post /applications/app-1/interview/confirm'] = {
      data: { ...proposed, interview: interview({ status: 'CONFIRMED', scheduledAt: future(2) }) },
    };
    fireEvent.click(panel.getByRole('button', { name: 'Confirmer ce créneau' }));
    expect(await screen.findByText('Créneau confirmé : le recruteur est prévenu.')).toBeInTheDocument();
    expect(sentBody(sent('post', '/applications/app-1/interview/confirm')[1])).toEqual({ slotId: 's1' });
    expect(panel.queryByText('Créneau déjà pris.')).not.toBeInTheDocument();
  });

  it('says when the calendar file cannot be read', async () => {
    have(makeApplication({ status: 'INTERVIEW', interview: interview({ scheduledAt: future(2) }) }));
    replies['get /applications/app-1/interview.ics'] = { status: 503 };
    show();
    const panel = await detail();
    fireEvent.click(panel.getByRole('button', { name: 'Ajouter à mon agenda' }));
    expect(await panel.findByText('Ce service est momentanément indisponible.')).toBeInTheDocument();
  });

  it('withdraws only once confirmed', async () => {
    have(makeApplication());
    show();
    const panel = await detail();
    fireEvent.click(panel.getByRole('button', { name: 'Retirer ma candidature' }));
    fireEvent.click(panel.getByRole('button', { name: 'Annuler' }));
    expect(panel.queryByText('Retirer cette candidature ?')).not.toBeInTheDocument();
    expect(sent('delete', '/applications/app-1')).toHaveLength(0);
    fireEvent.click(panel.getByRole('button', { name: 'Retirer ma candidature' }));
    fireEvent.click(panel.getByRole('button', { name: 'Oui, retirer' }));
    expect(await screen.findByText('Candidature retirée.')).toBeInTheDocument();
    expect(sent('delete', '/applications/app-1')).toHaveLength(1);
  });

  it.each<[MyTest['state'], RegExp]>([
    ['NOT_STARTED', /Passer le test/],
    ['IN_PROGRESS', /Reprendre le test/],
    ['EXPIRED', /Temps écoulé, sans réponse envoyée/],
    ['SUBMITTED', /Votre note : 80 %/],
  ])('shows a %s technical test (FE-JOB-12)', async (state, expected) => {
    have(makeApplication());
    replies['get /jobs/tests/me'] = {
      data: [{ jobId: 'job-1', durationMinutes: 20, questionCount: 5, passScore: 60, state, expiresAt: null, score: 80 } satisfies MyTest],
    };
    show();
    const panel = await detail();
    await panel.findByRole('heading', { name: 'Test technique' });
    expect(panel.getByRole('heading', { name: 'Test technique' }).nextElementSibling).toHaveTextContent(expected);
    const link = panel.queryByRole('link', { name: /le test$/ });
    if (state === 'NOT_STARTED' || state === 'IN_PROGRESS') expect(link).toHaveAttribute('href', '/candidate/tests/job-1');
    else expect(link).not.toBeInTheDocument();
  });

  it('stays usable without the tests and the reviews', async () => {
    replies['get /jobs/tests/me'] = { status: 503 };
    replies['get /applications/reviews/me'] = { status: 503 };
    have(makeApplication({ status: 'ACCEPTED' }));
    show();
    const panel = await detail();
    await waitFor(() => expect(sent('get', '/jobs/tests/me')).toHaveLength(1));
    expect(panel.getByRole('heading', { name: 'Historique' })).toBeInTheDocument();
    expect(panel.queryByRole('button', { name: 'Donner mon avis' })).not.toBeInTheDocument();
  });

  it('offers a review once the decision is made, then shows it (BE-COMP-06)', async () => {
    have(makeApplication({ id: 'app-2', jobId: 'job-2', status: 'REJECTED' }));
    replies['post /applications/app-2/review'] = {
      data: { id: 'rev-1', applicationId: 'app-2', status: 'PENDING', comment: 'Échanges clairs.', moderationReason: null },
    };
    show();
    const panel = await detail();
    fireEvent.click(await panel.findByRole('button', { name: 'Donner mon avis' }));
    expect(panel.getByText('Votre avis sur cette entreprise')).toBeInTheDocument();
    for (const five of panel.getAllByRole('radio', { name: /5 sur 5/ })) fireEvent.click(five);
    fireEvent.change(panel.getByLabelText('Commentaire'), { target: { value: 'Échanges clairs.' } });
    fireEvent.submit(panel.getByLabelText('Commentaire').closest('form')!);
    expect(await panel.findByRole('heading', { name: 'Mon avis' })).toBeInTheDocument();
    expect(panel.getByText('Échanges clairs.')).toBeInTheDocument();
    expect(sentBody(sent('post', '/applications/app-2/review')[0])).toMatchObject({ comment: 'Échanges clairs.' });
  });

  it('shows the notes of the AI on an interview, and erases them', async () => {
    have(makeApplication());
    const passage = { id: 'p1', candidate: true, text: 'J’ai ajouté un cache.', saidAt: '2026-12-20T10:02:00Z' };
    const notes = {
      applicationId: 'app-1', round: 1, jobTitle: 'Développeur backend', status: 'AGREED', agreedAt: '2026-12-20T10:00:00Z', deleteAfter: '2027-06-18T10:00:00Z',
      passages: [passage], points: [{ question: null, summary: 'A ajouté un cache pour aller plus vite.', quote: { text: passage.text, passage: 'p1' } }],
    };
    replies['get /applications/interview-notes/me'] = { data: [notes] };
    replies['delete /applications/app-1/interview/notes/1'] = { status: 204 };
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    show();
    const region = await screen.findByRole('region', { name: 'Notes de l’IA sur votre entretien' });
    expect(within(region).getByText('A ajouté un cache pour aller plus vite.')).toBeInTheDocument();
    expect(within(region).getByText('J’ai ajouté un cache.')).toBeInTheDocument();
    fireEvent.click(within(region).getByRole('button', { name: 'Effacer ces notes' }));
    expect(sent('delete', '/applications/app-1/interview/notes/1')).toHaveLength(0);
    confirm.mockReturnValue(true);
    replies['get /applications/interview-notes/me'] = { data: [{ ...notes, status: 'ERASED', passages: [], points: [] }] };
    fireEvent.click(within(region).getByRole('button', { name: 'Effacer ces notes' }));
    expect(await screen.findByText('Vous avez effacé les notes de l’IA de votre entretien.')).toBeInTheDocument();
    expect(sent('delete', '/applications/app-1/interview/notes/1')).toHaveLength(1);
  });
});
