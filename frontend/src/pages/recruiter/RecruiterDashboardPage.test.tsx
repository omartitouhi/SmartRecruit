import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isoDay } from '../../lib/format';
import { makeAccount, makeApplication, makeCompany, makeCompanyStats, makeJob, makeMatch, makeProfile, page } from '../../test/fixtures';
import { mockHttp } from '../../test/http';
import { renderAt } from '../../test/render';
import { RecruiterDashboardPage } from './RecruiterDashboardPage';

const STATS = 'get /dashboard/stats/company/company-1';
const FUNNEL = `${STATS}/funnel`;
const TRENDS = `${STATS}/trends`;
const AGENDA = 'get /applications/interviews/upcoming';
const funnel = {
  steps: [
    { status: 'RECEIVED', reached: 10, conversionRate: null },
    { status: 'INTERVIEW', reached: 4, conversionRate: 0.4 },
  ],
  rejected: 3,
  averageTimeToHireDays: 12.5,
};
const trends = {
  from: '2026-10-05',
  to: '2026-10-25',
  unit: 'WEEK',
  received: 12,
  previousReceived: 10,
  points: [
    { start: '2026-10-05', received: 12 },
    { start: '2026-10-12', received: 0 },
  ],
  steps: [
    { status: 'RECEIVED', averageDays: 2.5, left: 8 },
    { status: 'INTERVIEW', averageDays: null, left: 0 },
  ],
  sources: [
    { source: 'CAREER_SITE', received: 8, interviews: 4, hired: 1, averageScore: 71.5 },
    { source: null, received: 4, interviews: 0, hired: 0, averageScore: null },
  ],
};
const interview = { applicationId: 'app-1', jobId: 'job-1', candidateId: 'c1', scheduledAt: '2099-01-10T09:00:00Z', durationMinutes: 45, mode: 'VIDEO', location: null };
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = () => renderAt(<RecruiterDashboardPage />, { route: '/recruiter', account: makeAccount('RECRUITER') });
const region = async (name: string) => within(await screen.findByRole('region', { name }));

beforeEach(() => {
  routes = {
    'get /users/companies/me': { data: makeCompany() },
    [STATS]: { data: makeCompanyStats() },
    [FUNNEL]: { data: funnel },
    [TRENDS]: { data: trends },
    [AGENDA]: { data: [] },
    'get /jobs': { data: page([]) },
  };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
});
afterEach(() => vi.restoreAllMocks());

describe('sections of the recruiter dashboard', () => {
  it('lists the interviews to prepare, even when a profile or an offer cannot be read', async () => {
    routes[AGENDA] = { data: [interview, { ...interview, applicationId: 'app-2', jobId: 'gone', candidateId: 'gone', mode: 'PHONE' }] };
    routes['get /jobs/job-1'] = { data: makeJob() };
    routes['get /users/candidates/c1'] = { data: makeProfile({ id: 'c1' }) };
    show();
    const agenda = await region('Prochains entretiens');
    const [first, second] = await agenda.findAllByRole('listitem');
    expect(first).toHaveTextContent(/Amira Trabelsi · Développeur backend/);
    expect(within(first).getByRole('link', { name: 'Préparer' })).toHaveAttribute('href', '/recruiter/jobs/job-1/candidates?id=app-1');
    expect(second).toHaveTextContent(/Profil indisponible · Offre/);
  });

  it('lists the offers closing within 7 days, the nearest first', async () => {
    routes['get /jobs'] = {
      data: page([
        makeJob({ id: 'later', title: 'Dans cinq jours', applicationDeadline: isoDay(5), applicationsCount: null }),
        makeJob({ id: 'soon', title: 'Demain', applicationDeadline: isoDay(1), applicationsCount: null }),
        makeJob({ id: 'far', title: 'Dans un mois', applicationDeadline: isoDay(30) }),
        makeJob({ id: 'past', title: 'Hier', applicationDeadline: isoDay(-1) }),
        makeJob({ id: 'none', title: 'Sans date' }),
      ]),
    };
    show();
    const closing = await region('Clôture dans les 7 jours');
    const items = await closing.findAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Demain · 0 candidature');
    expect(items[1]).toHaveTextContent('Dans cinq jours');
    expect(within(items[0]).getByRole('link', { name: 'Prolonger' })).toHaveAttribute('href', '/recruiter/jobs/soon/edit');
  });

  it('ranks the best applications of the busiest offers, skipping what cannot be read', async () => {
    routes['get /jobs'] = { data: page([makeJob({ applicationsCount: 1 }), makeJob({ id: 'job-2', title: 'Comptable', applicationsCount: 4 })]) };
    const lists: Record<string, unknown> = {
      'job-1': [makeApplication({ id: 'best', candidateId: 'gone', matchScore: makeMatch(90) })],
      'job-2': [makeApplication({ id: 'second', candidateId: 'c1', matchScore: makeMatch(60) }), makeApplication({ id: 'unscored', matchScore: null })],
    };
    routes['get /users/candidates/c1'] = { data: makeProfile({ id: 'c1' }) };
    calls = mockHttp((c) => (c.url === '/applications' ? { data: lists[(c.params as { jobId: string }).jobId] } : routes[`${c.method} ${c.url}`] ?? { status: 404 }));
    show();
    const rows = within(await (await region('Candidatures les mieux classées')).findByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/Profil indisponible.*Développeur backend/);
    expect(rows[1]).toHaveTextContent(/Amira Trabelsi.*Comptable/);
  });

  it('shows a dash for a figure whose service is down', async () => {
    routes[STATS] = { data: makeCompanyStats({ averageDecisionDays: null, upcomingInterviews: null, jobsClosingSoon: null }) };
    show();
    for (const label of ['Délai moyen de décision', 'Entretiens à venir', 'Offres bientôt clôturées']) {
      expect((await screen.findByText(label)).nextSibling).toHaveTextContent('—');
    }
  });

  it('retries each section on its own', async () => {
    routes[AGENDA] = { status: 503, data: { message: 'Agenda indisponible.' } };
    routes['get /jobs'] = { status: 503, data: { message: 'Offres indisponibles.' } };
    show();
    const agenda = await region('Prochains entretiens');
    await agenda.findByText('Agenda indisponible.');
    const closing = await region('Clôture dans les 7 jours');
    await closing.findByText('Offres indisponibles.');
    const top = await region('Candidatures les mieux classées');
    await top.findByText('Offres indisponibles.');
    routes[AGENDA] = { data: [] };
    routes['get /jobs'] = { data: page([]) };
    for (const section of [agenda, closing, top]) fireEvent.click(section.getByRole('button', { name: 'Réessayer' }));
    expect(await agenda.findByText('Aucun entretien planifié')).toBeInTheDocument();
    expect(await closing.findByText('Aucune offre ne se termine bientôt')).toBeInTheDocument();
    expect(await top.findByText('Aucune candidature classée pour l’instant')).toBeInTheDocument();
  });

  it('retries the company', async () => {
    routes['get /users/companies/me'] = { status: 503 };
    show();
    await screen.findByText('Service indisponible');
    routes['get /users/companies/me'] = { data: makeCompany() };
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByRole('heading', { name: 'Carthage Fret' })).toBeInTheDocument();
  });
});

describe('hiring funnel (FE-DASH-03)', () => {
  it('shows the passage between steps and the time to hire', async () => {
    show();
    const panel = await region('Passage entre les étapes');
    const [received, met] = await panel.findAllByRole('listitem');
    expect(received).toHaveTextContent(/10$/);
    expect(met).toHaveTextContent(/4\s*40 % de l’étape précédente/);
    expect(panel.getByText(/Délai moyen d’embauche : 12,5 jours. Non retenues : 3./)).toBeInTheDocument();
    expect(panel.getByRole('button', { name: 'Exporter en CSV' })).toBeDisabled();
  });

  it('filters on an offer, drafts left out, and exports its applications', async () => {
    // jsdom has no object URLs.
    Object.assign(URL, { createObjectURL: () => 'blob:csv', revokeObjectURL: () => undefined });
    let file = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      file = this.download;
    });
    routes['get /jobs'] = { data: page([makeJob(), makeJob({ id: 'd', title: 'Brouillon', status: 'DRAFT' })]) };
    routes['get /applications/export'] = { status: 503, data: { message: 'Export indisponible.' } };
    show();
    const panel = await region('Passage entre les étapes');
    await panel.findByRole('option', { name: 'Développeur backend' });
    expect(panel.queryByRole('option', { name: 'Brouillon' })).not.toBeInTheDocument();
    routes[FUNNEL] = { data: { ...funnel, averageTimeToHireDays: null } };
    fireEvent.change(panel.getByLabelText('Offre'), { target: { value: 'job-1' } });
    expect(await panel.findByText(/pas encore d’embauche/)).toBeInTheDocument();
    expect(sent('get', '/dashboard/stats/company/company-1/funnel').at(-1)?.params).toEqual({ jobId: 'job-1' });

    fireEvent.click(panel.getByRole('button', { name: 'Exporter en CSV' }));
    expect(await panel.findByText('Export indisponible.')).toBeInTheDocument();
    routes['get /applications/export'] = { data: new Blob(['a;b']) };
    fireEvent.click(panel.getByRole('button', { name: 'Exporter en CSV' }));
    await waitFor(() => expect(file).toBe(`candidatures-developpeur-backend-${isoDay()}.csv`));
    expect(sent('get', '/applications/export').at(-1)?.params).toEqual({ jobId: 'job-1' });
    expect(panel.queryByText('Export indisponible.')).not.toBeInTheDocument();
  });

  it('retries the funnel and still works without the list of offers', async () => {
    routes['get /jobs'] = { status: 503 };
    routes[FUNNEL] = { status: 503 };
    show();
    const panel = await region('Passage entre les étapes');
    await panel.findByText('Service indisponible');
    routes[FUNNEL] = { data: funnel };
    fireEvent.click(panel.getByRole('button', { name: 'Réessayer' }));
    expect(await panel.findAllByRole('listitem')).toHaveLength(2);
    expect(within(panel.getByLabelText('Offre')).getAllByRole('option')).toHaveLength(1);
  });
});

describe('trends (FE-DASH-05)', () => {
  it('shows the applications over time, the time by step and the result of each source', async () => {
    show();
    const chart = await region('Candidatures par semaine');
    expect(chart.getByText(/12 candidatures, du .* \+20 % par rapport à la période précédente/)).toBeInTheDocument();
    expect(chart.getByText(/Semaine du 5 oct/)).toBeInTheDocument();
    const steps = await region('Temps passé à chaque étape');
    expect(steps.getAllByRole('listitem')).toHaveLength(1);
    expect(steps.getByText('2,5 jours')).toBeInTheDocument();
    const sources = await region('Origine des candidatures');
    expect(sources.getByRole('row', { name: /Site carrières 8 4 \(50 %\) 1 71,5/ })).toBeInTheDocument();
    expect(sources.getByRole('row', { name: /Origine non enregistrée 4 0 \(0 %\) 0 —/ })).toBeInTheDocument();
  });

  it('follows the period, and compares nothing when there was no application before', async () => {
    routes[TRENDS] = { data: { ...trends, unit: 'MONTH', received: 0, previousReceived: 0, points: [{ start: '2026-10-01', received: 0 }], steps: [], sources: [] } };
    show();
    const chart = await region('Candidatures par mois');
    expect(chart.queryByText(/par rapport à/)).not.toBeInTheDocument();
    expect(screen.getByText('Pas encore de durée')).toBeInTheDocument();
    expect(screen.getByText('Aucune candidature sur cette période')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Période'), { target: { value: '30' } });
    await waitFor(() => expect(sent('get', '/dashboard/stats/company/company-1/trends').at(-1)?.params).toEqual({ from: isoDay(-29) }));
  });
});
