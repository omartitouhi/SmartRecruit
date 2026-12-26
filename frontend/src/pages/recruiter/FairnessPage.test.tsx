import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeAccount, makeApplication, makeCompany, makeJob, page } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { FairnessReport, HumanReview, TeamHumanReview } from '../../types';
import { AdminFairnessPage } from '../admin/AdminFairnessPage';
import { ApplicationsPage } from '../candidate/ApplicationsPage';
import { FairnessPage } from './FairnessPage';

const recruiter = makeAccount('RECRUITER', { id: 'recruiter-id' });

const report: FairnessReport = {
  applications: 90,
  scored: 88,
  averageScore: 64.2,
  minGroupSize: 5,
  dimensions: [
    { key: 'EDUCATION', usedByScore: true, groups: [], hiddenApplications: 0, unknownApplications: 90, gaps: [] },
    {
      key: 'LOCATION',
      usedByScore: false,
      groups: [
        { key: 'Tunis', applications: 50, candidates: 48, averageScore: 65, interviewRate: 45.5, acceptanceRate: 0.8 },
        { key: 'Sfax', applications: 36, candidates: 36, averageScore: 64, interviewRate: 21.3, acceptanceRate: null },
      ],
      hiddenApplications: 4,
      unknownApplications: 0,
      gaps: [{ measure: 'INTERVIEW', group: 'Sfax', value: 21.3, reference: 'Tunis', referenceValue: 45.5, level: 'ALERT' }],
    },
    {
      key: 'EXPERIENCE',
      usedByScore: true,
      groups: [{ key: 'OVER_8', applications: 20, candidates: 20, averageScore: 50, interviewRate: 10, acceptanceRate: 10 }],
      hiddenApplications: 0,
      unknownApplications: 0,
      gaps: [{ measure: 'SCORE', group: 'OVER_8', value: 50, reference: 'UNDER_2', referenceValue: 70, level: 'WATCH' }],
    },
  ],
  engines: [
    { engine: 'llm', model: 'qwen', scores: 60, averageScore: 66, firstAt: '2026-10-02T08:00:00Z', lastAt: '2026-12-02T08:00:00Z' },
    { engine: null, model: null, scores: 28, averageScore: 60, firstAt: null, lastAt: null },
  ],
  humanReviews: { pending: 1, answered: 2, changed: 1, averageAnswerDays: 1.5 },
};

const asked: TeamHumanReview = {
  id: 'review-1',
  applicationId: 'app-1',
  jobId: 'job-1',
  candidateId: 'c1',
  anonymous: true,
  applicationStatus: 'REJECTED',
  score: null,
  decidedBy: 'recruiter-id',
  reason: 'Mon diplôme a été oublié',
  requestedAt: '2026-12-20T08:00:00Z',
  answeredAt: null,
  answeredBy: null,
  outcome: null,
  message: null,
};

let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const last = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).at(-1)!;

beforeEach(() => {
  replies = {
    'get /users/companies/me': { data: makeCompany() },
    'get /jobs': { data: page([makeJob()]) },
    'get /jobs/job-1': { data: makeJob() },
    'get /applications/fairness': { data: report },
    'get /applications/human-reviews': { data: [asked] },
    'get /applications/references/me': { data: [] },
    'get /applications/interview-notes/me': { data: [] },
  };
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`]);
});

describe('fairness centre of a company (FE-FAIR-02, FE-FAIR-03)', () => {
  const show = () => renderAt(<FairnessPage />, { route: '/recruiter/fairness', account: recruiter });

  it('compares the groups, flags the gaps and names the engines', async () => {
    show();
    const places = within(await screen.findByRole('region', { name: 'Lieu' }));
    expect(places.getByText('⚠ Alerte')).toBeInTheDocument();
    expect(places.getByText('Passage en entretien : 21,3 % pour « Sfax », 45,5 % pour « Tunis »')).toBeInTheDocument();
    expect(places.getByText('Le score ne tient jamais compte du lieu : un écart mérite une explication.')).toBeInTheDocument();
    const sfax = within(places.getByRole('row', { name: /Sfax/ }));
    expect(sfax.getByText('Écart signalé')).toBeInTheDocument();
    expect(sfax.getByText('Trop peu de candidats')).toBeInTheDocument();
    expect(places.getByRole('row', { name: /Tunis/ })).toHaveTextContent('0,8 %');
    expect(places.getByText(/^4 candidatures dans des groupes de moins de 5 candidats/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Formation' })).getByText(/Aucun groupe d’au moins 5/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Expérience' })).getByText(/50,0\/100 pour « 8 ans et plus »/)).toBeInTheDocument();
    const engines = within(screen.getByRole('region', { name: 'Moteurs de calcul' }));
    expect(engines.getByText('Modèle de langage')).toBeInTheDocument();
    expect(engines.getByText('Moteur non enregistré')).toBeInTheDocument();
    expect(screen.getByText(/2 revues humaines traitées, dont 1 avec un changement/)).toHaveTextContent('1,5 jours');
  });

  it('filters by period and by offer', async () => {
    show();
    await userEvent.selectOptions(await screen.findByLabelText('Offre'), await screen.findByRole('option', { name: 'Développeur backend' }));
    await waitFor(() => expect(last('get', '/applications/fairness').params).toEqual({ jobId: 'job-1' }));
    expect(last('get', '/applications/human-reviews').params).toEqual({ jobId: 'job-1' });
    replies['get /applications/fairness'] = { data: { ...report, applications: 0 } };
    await userEvent.selectOptions(screen.getByLabelText('Période'), '7');
    expect(await screen.findByText('Aucune candidature à analyser')).toBeInTheDocument();
    expect(last('get', '/applications/fairness').params).toMatchObject({ from: expect.any(String) });
  });

  it('answers a request, with a decision and an explanation', async () => {
    show();
    const item = within(await screen.findByRole('listitem', { name: 'Demande de Candidat anonyme' }));
    expect(item.getByText('Mon diplôme a été oublié')).toBeInTheDocument();
    await userEvent.click(item.getByRole('button', { name: 'Répondre' }));
    expect(item.getByText(/Vous avez vous-même refusé/)).toBeInTheDocument();
    // No score to set aside.
    expect(within(item.getByLabelText('Votre décision')).getAllByRole('option')).toHaveLength(3);
    await userEvent.click(item.getByRole('button', { name: 'Envoyer la réponse' }));
    expect(item.getByText('Choisissez une décision.')).toBeInTheDocument();
    expect(item.getByText('Expliquez votre décision au candidat.')).toBeInTheDocument();

    await userEvent.selectOptions(item.getByLabelText('Votre décision'), 'REOPENED');
    await userEvent.type(item.getByLabelText('Explication pour le candidat'), 'Dossier repris');
    replies['patch /applications/human-reviews/review-1'] = { status: 409, data: { message: 'Déjà répondu.' } };
    await userEvent.click(item.getByRole('button', { name: 'Envoyer la réponse' }));
    expect(await item.findByText('Déjà répondu.')).toBeInTheDocument();

    const answered = { ...asked, outcome: 'REOPENED', message: 'Dossier repris', answeredAt: '2026-12-21T08:00:00Z' };
    replies['patch /applications/human-reviews/review-1'] = { data: answered };
    replies['get /applications/human-reviews'] = { data: [answered] };
    await userEvent.click(item.getByRole('button', { name: 'Envoyer la réponse' }));
    expect(await screen.findByText('Réponse envoyée au candidat.')).toBeInTheDocument();
    expect(sentBody(last('patch', '/applications/human-reviews/review-1'))).toEqual({ outcome: 'REOPENED', message: 'Dossier repris' });
    expect(await screen.findByText('Aucune demande en attente.')).toBeInTheDocument();
    expect(screen.getByText('Candidature rouverte')).toBeInTheDocument();
  });

  it('shows the failures of each part, and asks for a company first', async () => {
    replies['get /applications/fairness'] = { status: 503 };
    replies['get /applications/human-reviews'] = { status: 500 };
    const { unmount } = show();
    expect(await screen.findByText('Service indisponible')).toBeInTheDocument();
    expect(await screen.findByText('Chargement impossible')).toBeInTheDocument();
    unmount();
    replies['get /users/companies/me'] = { status: 500 };
    show().unmount();
    replies['get /users/companies/me'] = { status: 404 };
    show();
    expect(await screen.findByText('Présentez d’abord votre entreprise')).toBeInTheDocument();
  });
});

describe('fairness centre of the platform', () => {
  it('shows the report, without the reviews to answer', async () => {
    renderAt(<AdminFairnessPage />, { route: '/admin/fairness', account: makeAccount('ADMIN') });
    expect(await screen.findByRole('region', { name: 'Lieu' })).toBeInTheDocument();
    expect(screen.queryByText('Revues humaines à traiter')).not.toBeInTheDocument();
    replies['get /applications/fairness'] = { status: 503 };
    await userEvent.selectOptions(screen.getByLabelText('Période'), '30');
    expect(await screen.findByText('Service indisponible')).toBeInTheDocument();
  });
});

describe('request of the candidate (FE-FAIR-01)', () => {
  const mine: HumanReview = { id: 'r', applicationId: 'app-1', reason: null, requestedAt: '2026-12-20T08:00:00Z', answeredAt: null, outcome: null, message: null };
  const show = (application = makeApplication(), reviews: HumanReview[] = []) => {
    Object.assign(replies, {
      'get /applications/me': { data: [application] },
      'get /applications/reviews/me': { data: [] },
      'get /jobs/tests/me': { data: [] },
      'get /applications/app-1/messages': { data: { open: false, messages: [] } },
      'get /applications/human-reviews/me': { data: reviews },
      'get /applications/ai-interviews/me': { data: [] },
      'get /applications/offer-letters/me': { data: [] },
    });
    return renderAt(<ApplicationsPage />, { route: '/candidate/applications', account: makeAccount('CANDIDATE', { id: 'candidate-id' }) });
  };

  it('asks for a human review, then waits', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Demander une revue humaine' }));
    await userEvent.type(screen.getByLabelText('Ce qui est à revoir (facultatif)'), ' Un poste oublié ');
    replies['post /applications/app-1/human-review'] = { status: 409, data: { message: 'Déjà demandée.' } };
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }));
    expect(await screen.findByText('Déjà demandée.')).toBeInTheDocument();
    replies['post /applications/app-1/human-review'] = { data: mine };
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }));
    expect(await screen.findByText('En attente')).toBeInTheDocument();
    expect(sentBody(last('post', '/applications/app-1/human-review'))).toEqual({ reason: 'Un poste oublié' });
    expect(screen.queryByRole('button', { name: 'Demander une revue humaine' })).not.toBeInTheDocument();
  });

  it('shows the answer, and offers a new review only after a new refusal', async () => {
    const answered: HumanReview = { ...mine, answeredAt: '2026-12-21T08:00:00Z', outcome: 'SCORE_SET_ASIDE', message: 'Score ignoré' };
    const { unmount } = show(makeApplication(), [answered]);
    expect(await screen.findByText('Score écarté')).toBeInTheDocument();
    expect(screen.getByText('Score ignoré')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Demander une revue humaine' })).not.toBeInTheDocument();
    unmount();
    show(
      makeApplication({ status: 'REJECTED', statusHistory: [{ status: 'REJECTED', changedAt: '2026-12-23T08:00:00Z', changedBy: 'x', message: null }] }),
      [answered],
    );
    expect(await screen.findByRole('button', { name: 'Demander une revue humaine' })).toBeInTheDocument();
  });

  it('has nothing to offer on an accepted application', async () => {
    show(makeApplication({ status: 'ACCEPTED' }));
    await screen.findByRole('complementary', { name: 'Détail de la candidature' });
    expect(screen.queryByText('Revue humaine')).not.toBeInTheDocument();
  });
});
