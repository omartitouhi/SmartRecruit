import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openBlob } from '../../lib/csv';
import { makeAccount, makeApplication, makeJob, makeMatch, makeProfile, makeRecruiterProfile } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { Application, CandidateProfile } from '../../types';
import { CandidateRankingPage } from './CandidateRankingPage';

vi.mock('../../lib/csv', async (original) => ({ ...(await original<typeof import('../../lib/csv')>()), openBlob: vi.fn() }));

type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const ROUTE = '/recruiter/jobs/job-1/candidates';
const show = (query = '') => renderAt(<CandidateRankingPage />, { route: ROUTE + query, path: '/recruiter/jobs/:jobId/candidates', account: makeAccount('RECRUITER') });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const detail = async () => within(await screen.findByRole('complementary', { name: 'Détail du candidat' }));
const rowOf = async (name: string) => within(within(await screen.findByRole('table')).getByText(name).closest('tr')!);

/** One application per candidate, with the profile the API gives for it. */
function apply(...list: [Partial<Application> & { id: string }, Partial<CandidateProfile> | null][]) {
  routes['get /applications'] = { data: list.map(([application]) => makeApplication({ candidateId: `c-${application.id}`, ...application })) };
  for (const [{ id }, profile] of list) if (profile) routes[`get /users/candidates/c-${id}`] = { data: makeProfile({ id: `c-${id}`, ...profile }) };
}

beforeEach(() => {
  vi.mocked(openBlob).mockReset();
  routes = {
    'get /jobs/job-1': { data: makeJob() },
    'get /jobs/job-1/test/results': { data: [] },
    'get /applications/message-templates': { data: [] },
  };
  apply(
    [{ id: 'a', matchScore: makeMatch(90) }, { firstName: 'Amira', lastName: 'Trabelsi', cvUrl: '/cv' }],
    [{ id: 'b', matchScore: makeMatch(70) }, { firstName: 'Bilel', lastName: 'Ben Ali' }],
  );
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
});

describe('badges of an application', () => {
  it('shows unexpected answers, the referrer and the test score', async () => {
    apply(
      [{ id: 'a', matchScore: makeMatch(90), outOfCriteria: true, referredBy: 'mate' }, { firstName: 'Amira', lastName: 'Trabelsi' }],
      [{ id: 'b', matchScore: makeMatch(70), referredBy: 'gone' }, { firstName: 'Bilel', lastName: 'Ben Ali' }],
      [{ id: 'c', matchScore: makeMatch(50) }, { firstName: 'Chaima', lastName: 'Saidi' }],
    );
    routes['get /users/recruiters/mate'] = { data: makeRecruiterProfile({ id: 'mate' }) };
    const result = { passed: false, score: null, submittedAt: null };
    routes['get /jobs/job-1/test/results'] = {
      data: [
        { ...result, candidateId: 'c-a', state: 'SUBMITTED', score: 85, passed: true, hasCode: true },
        { ...result, candidateId: 'c-b', state: 'EXPIRED' },
        { ...result, candidateId: 'c-c', state: 'IN_PROGRESS' },
      ],
    };
    show();
    const first = await rowOf('Amira Trabelsi');
    expect(first.getByText('Hors critères')).toBeInTheDocument();
    expect(await first.findByText('Cooptée par Sami Haddad')).toBeInTheDocument();
    expect(await first.findByText('Test : 85 %')).toBeInTheDocument();
    expect(first.getByRole('link', { name: 'Voir le code' })).toHaveAttribute('href', '/recruiter/jobs/job-1/test/c-a');
    const second = await rowOf('Bilel Ben Ali');
    expect(await second.findByText('Cooptée par un collègue')).toBeInTheDocument();
    expect(second.getByText('Test : non rendu')).toBeInTheDocument();
    expect((await rowOf('Chaima Saidi')).getByText('Test : en cours')).toBeInTheDocument();
  });

  it('shows the headline and the team rating on the cards of the pipeline', async () => {
    apply([{ id: 'a', notesCount: 2, averageRating: 4 }, { firstName: 'Amira', lastName: 'Trabelsi', headline: 'Ingénieure DevOps' }]);
    show('?view=board');
    await screen.findByRole('complementary');
    const card = within(screen.getByText('#1').closest('.candidate-cell')!.parentElement!);
    expect(card.getByText('Ingénieure DevOps')).toBeInTheDocument();
    expect(card.getByText('2 notes')).toBeInTheDocument();
    click('Liste');
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });
});

describe('comparing candidates (FE-APP-09)', () => {
  it('puts two candidates side by side, by criterion, skill, experience and education', async () => {
    const match = makeMatch(90);
    apply(
      [
        { id: 'a', matchScore: { ...match, criteria: [...match.criteria, { label: 'Tests', weight: 0, contribution: 0, explanation: 'Pas de test.' }] } },
        {
          firstName: 'Amira',
          lastName: 'Trabelsi',
          experiences: [{ title: 'Développeuse', company: 'Vermeg', startDate: '2022-01', endDate: null, description: null }] as unknown as CandidateProfile['experiences'],
          education: [{ degree: 'Master', institution: 'INSAT', year: 2021 }] as CandidateProfile['education'],
        },
      ],
      [{ id: 'b', matchScore: makeMatch(70) }, { firstName: 'Bilel', lastName: 'Ben Ali', skills: [] }],
    );
    show();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Sélectionner Amira Trabelsi' }));
    expect(screen.getByRole('button', { name: 'Comparer (1)' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner Bilel Ben Ali' }));
    click('Comparer (2)');

    const panel = within(screen.getByRole('region', { name: 'Comparaison des candidats' }));
    expect(panel.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Critère', 'Amira Trabelsi', 'Bilel Ben Ali']);
    const headers = panel.getAllByRole('rowheader').map((h) => h.textContent);
    expect(new Set(headers).size).toBe(headers.length);
    const cells = (label: string) => within(panel.getByRole('rowheader', { name: label }).closest('tr')!).getAllByRole('cell');
    expect(cells('Postes occupés')[0]).toHaveTextContent(/Développeuse · Vermeg/);
    expect(cells('Postes occupés')[1]).toHaveTextContent('Non renseigné');
    expect(cells('Diplômes')[0]).toHaveTextContent('Master · INSAT (2021)');
    expect(cells('Tests')[0]).toHaveTextContent('Non évalué');
    expect(cells('Tests')[1]).toHaveTextContent('Non renseigné');
    expect(cells('Compétences')[0]).toHaveTextContent('Java');
    expect(cells('Compétences')[1]).toHaveTextContent('Non renseigné');
    expect(cells('Compétences techniques')[0]).toHaveTextContent(/40,0 \/ 50,0.*4 des 5 compétences requises/);

    fireEvent.click(panel.getByRole('button', { name: 'Fermer la comparaison' }));
    expect(screen.queryByRole('region', { name: 'Comparaison des candidats' })).not.toBeInTheDocument();
  });

  it('compares an unscored application of a deleted account without its data', async () => {
    apply([{ id: 'a' }, { firstName: 'Amira', lastName: 'Trabelsi' }], [{ id: 'b', matchScore: null }, null]);
    routes['get /users/candidates/c-b'] = { data: { id: 'c-b', deleted: true } };
    show();
    for (const box of await screen.findAllByRole('checkbox', { name: /^Sélectionner/ })) fireEvent.click(box);
    click('Comparer (2)');
    const panel = within(screen.getByRole('region', { name: 'Comparaison des candidats' }));
    expect(panel.getByRole('columnheader', { name: 'Compte supprimé' })).toBeInTheDocument();
    for (const label of ['Compétences techniques', 'Compétences', 'Postes occupés', 'Diplômes']) {
      const row = panel.getByRole('rowheader', { name: label }).closest('tr')!;
      expect(within(row).getAllByRole('cell')[1]).toHaveTextContent('Non renseigné');
    }
  });

  it('refuses more than three, until one is unchecked', async () => {
    apply(...['Ali', 'Bob', 'Cyrine', 'Dali'].map((firstName, i): [{ id: string }, Partial<CandidateProfile>] => [{ id: String(i) }, { firstName, lastName: 'X' }]));
    show();
    for (const box of await screen.findAllByRole('checkbox', { name: /^Sélectionner/ })) fireEvent.click(box);
    click('Comparer (4)');
    expect(screen.getByText(/3 candidats au plus/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner Dali X' }));
    expect(screen.queryByText(/3 candidats au plus/)).not.toBeInTheDocument();
    click('Comparer (3)');
    expect(screen.getByRole('region', { name: 'Comparaison des candidats' })).toBeInTheDocument();
  });
});

describe('anonymous recruitment (BE-APP-09)', () => {
  it('hides the identity behind a number, and reads the full profile once revealed', async () => {
    apply(
      [{ id: 'a', status: 'IN_REVIEW', anonymous: true, matchScore: makeMatch(90) }, { firstName: '', lastName: '', email: '', anonymous: true }],
      [{ id: 'b', status: 'IN_REVIEW', anonymous: true, matchScore: null }, { firstName: '', lastName: '', email: '', anonymous: true }],
    );
    show();
    const panel = await detail();
    expect(panel.getByRole('heading', { name: 'Candidat n°1' })).toBeInTheDocument();
    expect(panel.getByText('Recrutement anonyme')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner Candidat n°1' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner Candidat n°2' }));
    click('Comparer (2)');
    expect(screen.getAllByText('Masqués (recrutement anonyme)')).toHaveLength(2);

    const revealed = makeApplication({ id: 'a', candidateId: 'c-a', status: 'INTERVIEW', matchScore: makeMatch(90), anonymous: false });
    routes['patch /applications/a/status'] = { data: revealed };
    routes['get /applications'] = { data: [revealed] };
    routes['get /users/candidates/c-a'] = { data: makeProfile({ id: 'c-a' }) };
    fireEvent.click(panel.getByRole('button', { name: /entretien/i }));
    fireEvent.click(panel.getByLabelText('Proposer des créneaux maintenant'));
    click('Confirmer');
    expect(await screen.findByRole('heading', { name: 'Amira Trabelsi' })).toBeInTheDocument();
    expect(sentBody(sent('patch', '/applications/a/status')[0])).toEqual({ status: 'INTERVIEW' });
  });
});

describe('detail panel actions', () => {
  it('opens the CV, or says why it cannot', async () => {
    routes['get /users/candidates/c-a/cv'] = { status: 503, data: { message: 'Stockage indisponible.' } };
    show();
    const panel = await detail();
    fireEvent.click(panel.getByRole('button', { name: 'Voir le CV' }));
    expect(await panel.findByText('Stockage indisponible.')).toBeInTheDocument();
    const cv = new Blob(['%PDF']);
    routes['get /users/candidates/c-a/cv'] = { data: cv };
    fireEvent.click(panel.getByRole('button', { name: 'Voir le CV' }));
    await waitFor(() => expect(openBlob).toHaveBeenCalledWith(cv));
  });

  it('requires a reason to reject, and fills the message from a template (FE-COMP-04)', async () => {
    apply([{ id: 'a', status: 'INTERVIEW' }, { firstName: 'Amira', lastName: 'Trabelsi' }]);
    routes['get /applications/message-templates'] = { data: [{ id: 't1', name: 'Refus', content: 'Bonjour {prenom}, pour {offre}.', updatedAt: '' }] };
    routes['patch /applications/a/status'] = { data: makeApplication({ id: 'a', candidateId: 'c-a', status: 'REJECTED' }) };
    show();
    const panel = await detail();
    fireEvent.click(panel.getByRole('button', { name: 'Ne pas retenir' }));
    click('Confirmer');
    expect(panel.getByText('Choisissez un motif : le candidat saura quoi améliorer.')).toBeInTheDocument();
    fireEvent.change(panel.getByLabelText('Motif du refus'), { target: { value: 'SKILLS' } });
    const change = panel.getByRole('button', { name: 'Confirmer' }).closest('.status-change') as HTMLElement;
    fireEvent.change(await within(change).findByLabelText('Partir d’un modèle'), { target: { value: 't1' } });
    click('Confirmer');
    await waitFor(() => expect(sent('patch', '/applications/a/status')).toHaveLength(1));
    expect(sentBody(sent('patch', '/applications/a/status')[0])).toMatchObject({
      status: 'REJECTED', rejectionReason: 'SKILLS', message: 'Bonjour Amira, pour Développeur backend.',
    });
    expect(await panel.findByText(/ne peut plus changer de statut/)).toBeInTheDocument();
  });

  it('shows refused interview actions and lets the recruiter step back', async () => {
    const interview = { scheduledAt: '2099-01-10T09:00:00Z', durationMinutes: 45, mode: 'VIDEO' as const, location: null, status: 'CONFIRMED' as const };
    apply([{ id: 'a', status: 'INTERVIEW', interview }, { firstName: 'Amira', lastName: 'Trabelsi' }]);
    routes['get /applications/a/interview.ics'] = { status: 503, data: { message: 'Agenda indisponible.' } };
    routes['delete /applications/a/interview'] = { status: 409, data: { message: 'Entretien déjà passé.' } };
    routes['post /applications/a/interview'] = { status: 400, data: { message: 'Créneau déjà pris.' } };
    show();
    const panel = await detail();
    fireEvent.click(panel.getByRole('button', { name: 'Ajouter à mon agenda' }));
    expect(await panel.findByText('Agenda indisponible.')).toBeInTheDocument();
    fireEvent.click(panel.getByRole('button', { name: 'Annuler l’entretien' }));
    fireEvent.click(panel.getByRole('button', { name: 'Garder' }));
    fireEvent.click(panel.getByRole('button', { name: 'Annuler l’entretien' }));
    fireEvent.click(panel.getByRole('button', { name: 'Oui, annuler l’entretien' }));
    expect(await panel.findByText('Entretien déjà passé.')).toBeInTheDocument();

    fireEvent.click(panel.getByRole('button', { name: 'Re-proposer des créneaux' }));
    fireEvent.click(panel.getByRole('button', { name: 'Annuler' }));
    fireEvent.click(panel.getByRole('button', { name: 'Re-proposer des créneaux' }));
    fireEvent.change(panel.getByLabelText(/Durée/), { target: { value: '5' } });
    fireEvent.click(panel.getByRole('button', { name: 'Envoyer les créneaux' }));
    expect(panel.getByText('Entre 15 et 480 minutes.')).toBeInTheDocument();
    expect(sent('post', '/applications/a/interview')).toHaveLength(0);
    fireEvent.change(panel.getByLabelText(/Durée/), { target: { value: '45' } });
    fireEvent.click(panel.getByRole('button', { name: 'Envoyer les créneaux' }));
    expect(await panel.findByText('Créneau déjà pris.')).toBeInTheDocument();
  });
});

describe('page address and loading', () => {
  it('selects a row with the keyboard', async () => {
    show();
    const second = (await screen.findByText('Bilel Ben Ali')).closest('tr')!;
    fireEvent.keyDown(second, { key: 'Tab' });
    expect(second).toHaveAttribute('aria-selected', 'false');
    fireEvent.keyDown(second, { key: 'Enter' });
    expect(second).toHaveAttribute('aria-selected', 'true');
  });

  it('shows every application for an unknown filter in the address', async () => {
    show('?filter=unknown');
    expect(await screen.findByRole('tab', { name: /Toutes/ })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Bilel Ben Ali')).toBeInTheDocument();
  });

  it('says when a filter matches nothing, and retries an offer that failed to load', async () => {
    routes['get /jobs/job-1'] = { status: 503 };
    show('?filter=DONE');
    await screen.findByText('Service indisponible');
    routes['get /jobs/job-1'] = { data: makeJob({ status: 'CLOSED' }) };
    click('Réessayer');
    expect(await screen.findByText('Rien dans cette catégorie')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Coopter' })).not.toBeInTheDocument();
  });
});
