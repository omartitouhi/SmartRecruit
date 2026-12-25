import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAccount, makeProfile } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { RecruitmentEvent } from '../../types';
import { EventsPage } from './EventsPage';
import { MarketPage } from './MarketPage';
import { PracticePage } from './PracticePage';
import { PracticeReportPage, PracticeReportsPage } from './PracticeReportsPage';

const account = makeAccount('CANDIDATE', { id: 'candidate-id' });
let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  replies = {};
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`]);
});

describe('recruitment events (FE-EVT-01)', () => {
  const event = (overrides: Partial<RecruitmentEvent> = {}): RecruitmentEvent => ({
    id: 'e1', title: 'Job dating', description: 'Venez nombreux.', startsAt: '2027-01-10T09:00:00Z', location: 'Tunis', onlineUrl: null, capacity: 10,
    jobIds: [], companyId: 'company-1', companyName: 'Carthage Fret', online: false, cancelled: false, registered: 8, waiting: 0, myPlace: null, ...overrides,
  });
  const show = () => renderAt(<EventsPage />, { route: '/candidate/events', account });
  const card = (name: string) => within(screen.getByRole('article', { name }));

  it('takes a place, then gives it back', async () => {
    replies['get /events'] = { data: [event(), event({ id: 'e2', title: 'Autre' })] };
    replies['put /events/e1/registration'] = { data: event({ myPlace: 'REGISTERED', registered: 9, onlineUrl: 'https://meet.tn/e1', online: true }) };
    replies['delete /events/e1/registration'] = { data: event() };
    show();
    expect(await screen.findByRole('heading', { name: 'Job dating' })).toBeInTheDocument();
    expect(card('Job dating').getByText('2 places restantes')).toBeInTheDocument();
    expect(card('Job dating').getByRole('link', { name: 'Carthage Fret' })).toHaveAttribute('href', '/candidate/companies/company-1');

    fireEvent.click(card('Job dating').getByRole('button', { name: 'S’inscrire' }));
    expect(await screen.findByText('Votre place est réservée.')).toBeInTheDocument();
    expect(card('Job dating').getByText('Place réservée')).toBeInTheDocument();
    expect(card('Job dating').getByText('Tunis · En ligne')).toBeInTheDocument();
    expect(card('Job dating').getByRole('link', { name: 'Rejoindre en ligne' })).toHaveAttribute('href', 'https://meet.tn/e1');
    expect(card('Autre').getByRole('button', { name: 'S’inscrire' })).toBeEnabled();

    fireEvent.click(card('Job dating').getByRole('button', { name: 'Se désinscrire' }));
    expect(await screen.findByText('Inscription annulée.')).toBeInTheDocument();
    expect(sent('delete', '/events/e1/registration')).toHaveLength(1);
  });

  it('offers the waiting list of a full event and links the offers presented', async () => {
    const full = event({ registered: 10, jobIds: ['j1', 'j2'], description: null });
    replies['get /events'] = { data: [full, event({ id: 'e2', title: 'Une offre', jobIds: ['j3'] })] };
    replies['put /events/e1/registration'] = { data: { ...full, waiting: 1, myPlace: 'WAITING' } };
    show();
    expect(await screen.findByText('Complet')).toBeInTheDocument();
    expect(card('Job dating').getByRole('link', { name: 'Offre présentée 2' })).toHaveAttribute('href', '/candidate/jobs/j2');
    expect(card('Une offre').getByRole('link', { name: 'Offre présentée' })).toHaveAttribute('href', '/candidate/jobs/j3');
    click('Rejoindre la liste d’attente');
    expect(await screen.findByText(/Vous êtes en liste d’attente/)).toBeInTheDocument();
    expect(screen.getByText('En liste d’attente')).toBeInTheDocument();
  });

  it('shows why a registration is refused', async () => {
    replies['get /events'] = { data: [event()] };
    replies['put /events/e1/registration'] = { status: 409, data: { message: 'Cet événement est annulé.' } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'S’inscrire' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cet événement est annulé.');
    expect(screen.getByRole('button', { name: 'S’inscrire' })).toBeEnabled();
  });

  it('handles a failed load, then an empty list', async () => {
    replies['get /events'] = { status: 503 };
    show();
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    replies['get /events'] = { data: [] };
    fireEvent.click(retry);
    expect(await screen.findByText('Aucun événement à venir')).toBeInTheDocument();
  });
});

describe('interview practice (FE-INT-05)', () => {
  const PRACTICE = 'post /ai/interview/practice';
  const FEEDBACK = 'post /ai/interview/practice/feedback';
  const questions = [
    { category: 'TECHNIQUE', question: 'Qu’est-ce qu’un index ?', skills: ['SQL'] },
    { category: 'COMPORTEMENTAL', question: 'Parlez d’un conflit.', skills: [] },
  ];
  const show = () => renderAt(<PracticePage />, { route: '/candidate/practice/job-1', path: '/candidate/practice/:jobId', account });

  const NEXT = 'post /ai/interview/practice/next';
  const REPORTS = 'post /ai/interview/practice/reports';
  const report = (overrides = {}) => ({
    type: 'HR', difficulty: 'HARD', mode: 'WRITTEN', jobId: 'job-1', id: null, jobTitle: 'Dev', createdAt: '2026-12-24T10:00:00Z', score: 74, previousScore: 62,
    exchanges: [
      { ...questions[0], followUp: false, answer: 'Un arbre B.', score: 90, strengths: ['Précis'], improvements: [], seconds: null, presence: null },
      { ...questions[1], followUp: true, answer: 'J’ai écouté.', score: 58, strengths: [], improvements: ['Donnez un exemple'], seconds: null, presence: null },
    ],
    criteria: [{ criterion: 'RESULT', met: 1, total: 2, previousMet: 0, previousTotal: 2 }],
    priorities: [{ criterion: 'RESULT', exchange: 1, recurring: true }],
    skillsToReview: ['SQL'],
    ...overrides,
  });

  it('lets the candidate choose, adapts each question, then saves the report only when asked', async () => {
    replies[PRACTICE] = { data: { questions } };
    replies[NEXT] = { data: { question: { ...questions[1], followUp: true } } };
    replies[FEEDBACK] = { status: 503 };
    show();
    // FE-INT-07 : en vidéo avec l’IA, ou par écrit.
    const written = await screen.findByRole('button', { name: 'Répondre par écrit' });
    expect(screen.getByText('Rien n’est transmis à l’entreprise, ni enregistré sans votre accord.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /^RH/ }));
    fireEvent.click(screen.getByRole('radio', { name: /^Exigeant/ }));
    await waitFor(() => expect(written).toBeEnabled());
    expect(sentBody(sent('post', '/ai/interview/practice').at(-1)!)).toEqual({ jobId: 'job-1', type: 'HR', difficulty: 'HARD' });
    fireEvent.click(written);
    expect(await screen.findByLabelText('Qu’est-ce qu’un index ?')).toBeInTheDocument();
    expect(screen.getByText('Question 1 sur 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Passer la question' })).toBeInTheDocument();
    type('Qu’est-ce qu’un index ?', 'Un arbre B.');
    click('Envoyer ma réponse');
    expect(await screen.findByLabelText('Parlez d’un conflit.')).toHaveValue('');
    expect(screen.getByText('· relance', { exact: false }).closest('p')).toHaveTextContent('Question 1 sur 2 · relance');
    expect(sentBody(sent('post', '/ai/interview/practice/next')[0])).toEqual({
      jobId: 'job-1', type: 'HR', difficulty: 'HARD', exchanges: [{ ...questions[0], followUp: false, answer: 'Un arbre B.' }],
    });

    replies[NEXT] = { data: { question: null } };
    type('Parlez d’un conflit.', 'J’ai écouté.');
    click('Envoyer ma réponse');
    // A failure keeps the last answer.
    expect(await screen.findByRole('alert')).toHaveTextContent('momentanément indisponible');
    expect(screen.getByLabelText('Parlez d’un conflit.')).toHaveValue('J’ai écouté.');

    replies[FEEDBACK] = {
      data: {
        score: 74, engine: 'llm',
        answers: [
          { question: questions[0].question, score: 90, strengths: ['Précis'], improvements: [] },
          { question: questions[1].question, score: 58, strengths: [], improvements: ['Donnez un exemple'] },
        ],
      },
    };
    replies[REPORTS] = { data: report() };
    click('Terminer et voir mon bilan');
    // The focus moves in an effect, which may run just after the title is found.
    const title = await screen.findByRole('heading', { name: 'Votre bilan' });
    await waitFor(() => expect(title).toHaveFocus());
    expect(sentBody(sent('post', '/ai/interview/practice/reports')[0])).toEqual({
      jobId: 'job-1', type: 'HR', difficulty: 'HARD', mode: 'WRITTEN', save: false, exchanges: report().exchanges,
    });
    expect(screen.getByText('74')).toBeInTheDocument();
    expect(screen.getByText('12 points de plus que la dernière fois.')).toBeInTheDocument();
    const plan = within(screen.getByRole('region', { name: 'À corriger en priorité' }));
    expect(plan.getByText('Donner un résultat')).toBeInTheDocument();
    expect(plan.getByText('Déjà à corriger la dernière fois')).toBeInTheDocument();
    expect(plan.getByText('Parlez d’un conflit.')).toBeInTheDocument();
    expect(plan.getByText('SQL')).toBeInTheDocument();
    expect(screen.getByText('1 sur 2')).toBeInTheDocument();
    expect(screen.getByText('0 sur 2 la dernière fois')).toBeInTheDocument();
    const first = within(screen.getByRole('region', { name: 'Réponse 1' }));
    expect(first.getByText('90/100')).toBeInTheDocument();
    expect(first.queryByText('À améliorer')).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Réponse 2' })).getByText('Relance')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Retour à l’offre' })).toHaveAttribute('href', '/candidate/jobs/job-1');

    replies[REPORTS] = { status: 503 };
    click('Enregistrer mon bilan');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    replies[REPORTS] = { data: report({ id: 'r1' }) };
    click('Enregistrer mon bilan');
    expect(await screen.findByText(/Bilan enregistré, visible par vous seul/)).toBeInTheDocument();
    expect(sentBody(sent('post', '/ai/interview/practice/reports').at(-1)!)).toMatchObject({ save: true });
    expect(screen.queryByRole('button', { name: 'Enregistrer mon bilan' })).not.toBeInTheDocument();

    click('Recommencer');
    expect(await screen.findByRole('radio', { name: /^Exigeant/ })).toBeChecked();
  });

  it('lists the saved reports, opens one and deletes one', async () => {
    const summary = { id: 'r1', jobId: 'job-1', jobTitle: 'Dev', type: 'HR', difficulty: 'HARD', mode: 'WRITTEN', score: 74, createdAt: '2026-12-24T10:00:00Z', mainPriority: 'RESULT' };
    replies['get /ai/interview/practice/reports'] = { data: [summary] };
    renderAt(<PracticeReportsPage />, { route: '/candidate/practice', account });
    expect(await screen.findByRole('link', { name: 'Dev' })).toHaveAttribute('href', '/candidate/practice/reports/r1');
    expect(screen.getByText('74/100')).toBeInTheDocument();
    expect(screen.getByText('Donner un résultat')).toBeInTheDocument();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    click(/^Supprimer le bilan/);
    expect(sent('delete', '/ai/interview/practice/reports/r1')).toHaveLength(0);
    replies['delete /ai/interview/practice/reports/r1'] = { status: 503 };
    click(/^Supprimer le bilan/);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    replies['delete /ai/interview/practice/reports/r1'] = { status: 204 };
    click(/^Supprimer le bilan/);
    expect(await screen.findByText('Aucun bilan enregistré')).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('shows a saved report, or says that it no longer exists', async () => {
    replies['get /ai/interview/practice/reports/r1'] = { data: report({ id: 'r1', previousScore: 74, priorities: [], skillsToReview: [] }) };
    const { unmount } = renderAt(<PracticeReportPage />, { route: '/candidate/practice/reports/r1', path: '/candidate/practice/reports/:reportId', account });
    expect(await screen.findByRole('heading', { name: 'Dev' })).toBeInTheDocument();
    expect(screen.getByText('Même note que la dernière fois.')).toBeInTheDocument();
    expect(screen.getByText(/essayez une difficulté plus élevée/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Refaire une simulation' })).toHaveAttribute('href', '/candidate/practice/job-1');
    unmount();
    replies['get /ai/interview/practice/reports/r1'] = { status: 404, data: { message: 'Ce bilan n’existe pas ou a été supprimé.' } };
    renderAt(<PracticeReportPage />, { route: '/candidate/practice/reports/r1', path: '/candidate/practice/reports/:reportId', account });
    expect(await screen.findByText(/n’existe pas ou a été supprimé/)).toBeInTheDocument();
  });

  it('asks for a CV first (422), and offers a retry on another failure', async () => {
    replies[PRACTICE] = { status: 503 };
    show();
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    replies[PRACTICE] = { status: 422 };
    fireEvent.click(retry);
    expect(await screen.findByText('Déposez d’abord votre CV')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ouvrir mon profil' })).toHaveAttribute('href', '/candidate/profile');
  });

  it('offers a retry when the AI has no question', async () => {
    replies[PRACTICE] = { data: { questions: [] } };
    show();
    expect(await screen.findByText('Aucune question pour cette offre')).toBeInTheDocument();
    replies[PRACTICE] = { data: { questions } };
    click('Réessayer');
    expect(await screen.findByRole('button', { name: 'Répondre par écrit' })).toBeInTheDocument();
  });
});

describe('market trends (FE-DASH-04)', () => {
  const MARKET = 'get /dashboard/stats/market';
  const show = () => renderAt(<MarketPage />, { route: '/candidate/market', account });
  const stats = {
    offers: 12,
    skills: [{ name: 'java', offers: 8 }, { name: 'Kubernetes', offers: 4 }],
    contracts: [{ name: 'CDI', offers: 9 }, { name: 'AUTRE', offers: 3 }],
    cities: [],
  };

  it('compares the wanted skills with the profile and filters by city', async () => {
    replies[MARKET] = { data: stats };
    replies['get /users/candidates/me'] = { data: makeProfile() };
    show();
    expect(await screen.findByText('12 offres prises en compte.')).toBeInTheDocument();
    const skills = within(screen.getByRole('region', { name: 'Compétences les plus demandées' }));
    await waitFor(() => expect(skills.getAllByRole('listitem')[0]).toHaveTextContent('Dans votre profil'));
    expect(skills.getAllByRole('listitem')[1]).not.toHaveTextContent('Dans votre profil');
    expect(screen.getByRole('region', { name: 'Contrats' })).toHaveTextContent('AUTRE');

    replies[MARKET] = { data: { ...stats, offers: 0 } };
    type('Ville', ' Sfax ');
    click('Filtrer');
    expect(await screen.findByText('Aucune offre récente')).toBeInTheDocument();
    expect(sent('get', '/dashboard/stats/market').at(-1)?.params).toEqual({ location: 'Sfax' });
  });

  it('works without a profile, and offers a retry when the trends cannot be loaded', async () => {
    replies[MARKET] = { status: 503 };
    replies['get /users/candidates/me'] = { status: 404 };
    show();
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    replies[MARKET] = { data: stats };
    fireEvent.click(retry);
    expect(await screen.findByText('Kubernetes')).toBeInTheDocument();
    expect(screen.queryByText('Dans votre profil')).not.toBeInTheDocument();
  });
});
