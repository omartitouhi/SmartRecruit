import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FirstInterviewAnnouncement } from '../../components/domain/FirstInterviewAnnouncement';
import { MyFirstInterviewNotice } from '../../components/domain/MyFirstInterviewNotice';
import { makeAccount, makeApplication, makeJob, makeProfile } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { FakeStream, FakeTrack, stubMedia } from '../../test/media';
import { renderAt } from '../../test/render';
import type { FirstInterviewNotes, FirstInterviewSetup, FirstInterviewSummary, MyFirstInterview, TeamFirstInterview } from '../../types';
import { MyFirstInterviewPage } from '../candidate/MyFirstInterviewPage';
import { CandidateRankingPage } from './CandidateRankingPage';
import { FirstInterviewPage } from './FirstInterviewPage';
import { FirstInterviewSetupPage } from './FirstInterviewSetupPage';

const recorder = vi.hoisted(() => ({ stop: vi.fn(async () => new Blob(['wav'])), cancel: vi.fn(), original: () => new Blob(['voix']) }));
vi.mock('../../lib/recorder', async (original) => ({ ...(await original<object>()), record: () => recorder }));

const BASE = '/applications/ai-interviews';
const later = '2099-01-10T17:00:00Z';
const questions = [
  { criterion: 'Motivation', text: 'Pourquoi ce poste ?' },
  { criterion: 'Expérience', text: 'Racontez un projet.' },
];
const notes: FirstInterviewNotes = {
  engine: 'rules', preparedAt: '2026-12-20T08:00:00Z',
  criteria: [
    { criterion: 'Motivation', level: 'TO_CHECK', evidence: [], missing: [] },
    { criterion: 'Expérience', level: 'PARTIAL', evidence: [{ quote: 'réduit de 30 %', shows: 'RESULT' }], missing: ['SITUATION'] },
  ],
};
const setup = (o: Partial<FirstInterviewSetup> = {}): FirstInterviewSetup => ({
  jobId: 'job-1', saved: false, enabled: false, autoInvite: false, questions, followUps: 1, daysToAnswer: 7, retentionDays: 180, ...o,
});
const mine = (o: Partial<MyFirstInterview> = {}): MyFirstInterview => ({
  applicationId: 'app-1', jobId: 'job-1', jobTitle: 'Développeur backend', status: 'INVITED', mode: null, open: true, expired: false, anonymous: false,
  expiresAt: later, questions: 2, followUps: 1, retentionDays: 180, voiceConsent: false, withoutAiOnly: false, consentAt: null, completedAt: null,
  deleteAfter: later, current: null, form: null, exchanges: [], notes: null, ...o,
});
const talking = (o: Partial<MyFirstInterview> = {}) => mine({
  status: 'IN_PROGRESS', mode: 'AI', consentAt: '2026-12-20T08:00:00Z',
  current: { step: 0, question: 0, criterion: 'Motivation', text: 'Pourquoi ce poste ?', followUp: false }, ...o,
});
const team = (o: Partial<TeamFirstInterview> = {}): TeamFirstInterview => ({
  applicationId: 'app-1', jobId: 'job-1', candidateId: 'c1', jobTitle: 'Développeur backend', status: 'COMPLETED', mode: 'AI', expired: false,
  anonymous: false, expiresAt: later, completedAt: '2026-12-20T08:00:00Z', deleteAfter: later, questions,
  exchanges: [
    { question: 0, text: 'Pourquoi ce poste ?', followUp: false, answer: '', recorded: false },
    { question: 1, text: 'Racontez un projet.', followUp: false, answer: 'Le délai a été réduit de 30 %.', recorded: true },
    { question: 1, text: 'Où était-ce ?', followUp: true, answer: 'Dans une banque.', recorded: false },
  ],
  notes, notesPending: false, review: null, ...o,
});
const summary = (o: Partial<FirstInterviewSummary> = {}): FirstInterviewSummary => ({
  applicationId: 'app-1', status: 'COMPLETED', mode: 'AI', expired: false, expiresAt: later, completedAt: '2026-12-20T08:00:00Z', reviewed: false, ...o,
});

let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const last = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).at(-1)!;

beforeEach(() => {
  replies = {
    'get /jobs/job-1': { data: makeJob() },
    'get /users/candidates/c1': { data: makeProfile({ id: 'c1', firstName: 'Amira', lastName: 'Trabelsi' }) },
    'get /ai/interview/practice/video/status': { data: { speech: true, interviewer: false } },
    [`get ${BASE}/jobs/job-1/setup`]: { data: setup() },
    [`get ${BASE}/app-1`]: { data: team() },
    [`get ${BASE}/me/app-1`]: { data: mine() },
  };
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`]);
});
afterEach(() => vi.useRealTimers());

describe('setup of the first interview (FE-AIINT-01)', () => {
  const show = () => renderAt(<FirstInterviewSetupPage />, { route: '/recruiter/jobs/job-1/first-interview', path: '/recruiter/jobs/:jobId/first-interview', account: makeAccount('RECRUITER') });

  it('saves the questions, and warns about private life', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByLabelText('Proposer un premier entretien pour cette offre'));
    await user.click(screen.getByLabelText('Inviter automatiquement chaque nouvelle candidature'));
    await user.click(screen.getByRole('button', { name: 'Monter la question 2' }));
    expect(screen.getByLabelText('Critère 1')).toHaveValue('Expérience');
    await user.click(screen.getByRole('button', { name: 'Ajouter une question' }));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByText('Nommez le critère.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Critère 3'), 'Vie');
    await user.type(screen.getByLabelText('Question 3'), 'Avez-vous des enfants ?');
    expect(screen.getByText(/toucher à la vie privée/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retirer la question 3' }));
    await user.selectOptions(screen.getByLabelText('Ajouter une question sur une compétence de l’offre'), 'Java');
    await user.clear(screen.getByLabelText('Jours pour répondre'));
    await user.type(screen.getByLabelText('Jours pour répondre'), '40');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByText('Entre 2 et 30 jours.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Jours pour répondre'));
    await user.type(screen.getByLabelText('Jours pour répondre'), '10');
    await user.selectOptions(screen.getByLabelText('Relances de l’IA par question'), '2');
    await user.selectOptions(screen.getByLabelText('Effacer les réponses après'), '90');

    replies[`put ${BASE}/jobs/job-1/setup`] = { status: 500 };
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    replies[`put ${BASE}/jobs/job-1/setup`] = { data: setup({ saved: true, enabled: true }) };
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('link', { name: 'Choisir les candidats à inviter' })).toHaveAttribute('href', '/recruiter/jobs/job-1/candidates');
    expect(sentBody(last('put', `${BASE}/jobs/job-1/setup`))).toMatchObject({
      enabled: true, autoInvite: true, followUps: 2, daysToAnswer: 10, retentionDays: 90,
      questions: [{ criterion: 'Expérience' }, { criterion: 'Motivation' }, { criterion: 'Java' }],
    });
  });

  it('says when the offer is not theirs', async () => {
    replies[`get ${BASE}/jobs/job-1/setup`] = { status: 403 };
    show();
    expect(await screen.findByText('Offre introuvable')).toBeInTheDocument();
  });

  it('is announced on the offer, only when enabled', async () => {
    replies[`get ${BASE}/jobs/job-1/announcement`] = { data: { enabled: true, questions: 2, daysToAnswer: 7, retentionDays: 90 } };
    renderAt(<FirstInterviewAnnouncement jobId="job-1" />);
    expect(await screen.findByText(/2 questions, 7 jours pour répondre/)).toBeInTheDocument();
    expect(screen.getByText(/mêmes questions sans IA/)).toBeInTheDocument();
  });
});

describe('answers of the candidate (FE-AIINT-02)', () => {
  const show = () => renderAt(<MyFirstInterviewPage />, { route: '/candidate/first-interview/app-1', path: '/candidate/first-interview/:applicationId', account: makeAccount('CANDIDATE') });

  it('starts with the AI only after an agreement, the voice apart', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Commencer l’entretien' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Choisissez comment répondre.');
    await user.click(screen.getByRole('radio', { name: /Avec l’IA/ }));
    await user.click(screen.getByRole('button', { name: 'Commencer l’entretien' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Cochez votre accord');
    expect(screen.getByLabelText(/enregistrement de ma voix/)).not.toBeChecked();
    await user.click(screen.getByLabelText(/J’accepte de passer cet entretien/));
    replies[`post ${BASE}/me/app-1/start`] = { data: talking() };
    await user.click(screen.getByRole('button', { name: 'Commencer l’entretien' }));
    expect(await screen.findByText('Pourquoi ce poste ?')).toBeInTheDocument();
    expect(sentBody(last('post', `${BASE}/me/app-1/start`))).toEqual({ mode: 'AI', consent: true, voice: false });
    expect(screen.queryByRole('button', { name: 'Répondre à voix haute' })).not.toBeInTheDocument();
  });

  it('writes the answer, follows up, or skips', async () => {
    const user = userEvent.setup();
    replies[`get ${BASE}/me/app-1`] = { data: talking() };
    show();
    await user.type(await screen.findByLabelText('Votre réponse'), 'Le produit');
    replies[`post ${BASE}/me/app-1/answers`] = { status: 409, data: { message: 'Déjà enregistrée' } };
    await user.click(screen.getByRole('button', { name: 'Envoyer ma réponse' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Votre réponse')).toHaveValue('Le produit');
    replies[`post ${BASE}/me/app-1/answers`] = {
      data: talking({ current: { step: 1, question: 0, criterion: 'Motivation', text: 'Pourquoi maintenant ?', followUp: true } }),
    };
    await user.click(screen.getByRole('button', { name: 'Envoyer ma réponse' }));
    expect(await screen.findByText('Pourquoi maintenant ?')).toBeInTheDocument();
    expect(screen.getByLabelText('Votre réponse')).toHaveValue('');
    const form = last('post', `${BASE}/me/app-1/answers`).data as FormData;
    expect([form.get('step'), form.get('answer'), form.get('audio')]).toEqual(['0', 'Le produit', null]);

    replies[`post ${BASE}/me/app-1/answers`] = { data: talking({ status: 'COMPLETED', open: false, current: null, notes, exchanges: [
      { step: 0, question: 0, text: 'Pourquoi ce poste ?', followUp: false, answer: 'Le produit', recorded: false, answeredAt: later },
    ] }) };
    await user.click(screen.getByRole('button', { name: 'Passer la question' }));
    expect(await screen.findByText('Vos réponses sont envoyées')).toBeInTheDocument();
    expect(screen.getByText('réduit de 30 %')).toBeInTheDocument();
  });

  it('records out loud, lets the candidate correct the text, then sends both', async () => {
    const user = userEvent.setup();
    const getUserMedia = vi.fn(async () => new FakeStream([new FakeTrack('audio')]));
    stubMedia({ getUserMedia });
    replies[`get ${BASE}/me/app-1`] = { data: talking({ voiceConsent: true }) };
    replies['post /ai/interview/practice/video/transcribe'] = { data: { text: 'Le produi', durationSeconds: 3 } };
    show();
    await user.click(await screen.findByRole('button', { name: 'Répondre à voix haute' }));
    expect(getUserMedia).toHaveBeenCalledWith({ audio: expect.anything() });
    await user.click(await screen.findByRole('button', { name: 'Annuler' }));
    expect(recorder.cancel).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Répondre à voix haute' }));
    await user.click(await screen.findByRole('button', { name: 'J’ai terminé' }));
    await waitFor(() => expect(screen.getByLabelText('Votre réponse')).toHaveValue('Le produi'));
    await user.type(screen.getByLabelText('Votre réponse'), 't');
    replies[`post ${BASE}/me/app-1/answers`] = { data: talking({ voiceConsent: true, current: { step: 1, question: 1, criterion: 'Expérience', text: 'Racontez un projet.', followUp: false } }) };
    await user.click(screen.getByRole('button', { name: 'Envoyer ma réponse' }));
    await screen.findByText('Racontez un projet.');
    const form = last('post', `${BASE}/me/app-1/answers`).data as FormData;
    expect(form.get('answer')).toBe('Le produit');
    expect(form.get('audio')).toBeInstanceOf(Blob);

    replies['post /ai/interview/practice/video/transcribe'] = { data: { text: ' ', durationSeconds: 1 } };
    await user.click(screen.getByRole('button', { name: 'Répondre à voix haute' }));
    await user.click(await screen.findByRole('button', { name: 'J’ai terminé' }));
    expect(await screen.findByText(/Je n’ai rien entendu/)).toBeInTheDocument();
    vi.mocked(getUserMedia).mockRejectedValueOnce(new Error('denied'));
    await user.click(screen.getByRole('button', { name: 'Répondre à voix haute' }));
    expect(await screen.findByText(/Le micro n’est pas accessible/)).toBeInTheDocument();
  });

  it('answers the same questions without AI, and keeps a draft', async () => {
    const user = userEvent.setup();
    const view = show();
    await user.click(await screen.findByRole('radio', { name: /Sans IA/ }));
    replies[`post ${BASE}/me/app-1/start`] = { data: mine({ status: 'IN_PROGRESS', mode: 'WITHOUT_AI', form: questions }) };
    await user.click(screen.getByRole('button', { name: 'Ouvrir le formulaire' }));
    await user.click(await screen.findByRole('button', { name: 'Envoyer mes réponses' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Répondez à au moins une question.');
    await user.type(screen.getByLabelText('Racontez un projet.'), 'Une API');
    view.unmount();
    replies[`get ${BASE}/me/app-1`] = replies[`post ${BASE}/me/app-1/start`];
    show();
    expect(await screen.findByLabelText('Racontez un projet.')).toHaveValue('Une API');
    replies[`post ${BASE}/me/app-1/form`] = { data: mine({ status: 'COMPLETED', mode: 'WITHOUT_AI', open: false }) };
    await user.click(screen.getByRole('button', { name: 'Envoyer mes réponses' }));
    expect(await screen.findByText('Vos réponses sont envoyées')).toBeInTheDocument();
    expect(sentBody(last('post', `${BASE}/me/app-1/form`))).toEqual({ answers: ['', 'Une API'] });
    expect(screen.queryByRole('button', { name: 'Retirer mon accord' })).not.toBeInTheDocument();
  });

  it('takes the agreement back, then offers the form only', async () => {
    const user = userEvent.setup();
    replies[`get ${BASE}/me/app-1`] = { data: talking() };
    replies[`delete ${BASE}/me/app-1/consent`] = { data: mine({ withoutAiOnly: true }) };
    show();
    await user.click(await screen.findByRole('button', { name: 'Retirer mon accord' }));
    await user.click(screen.getByRole('button', { name: 'Oui, tout effacer' }));
    expect(await screen.findByText(/Vous avez retiré votre accord et vos réponses sont effacées/)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ouvrir le formulaire' })).toBeInTheDocument();
  });

  it.each([
    [{ expired: true, open: false }, 'Le délai est dépassé'],
    [{ open: false }, /n’est plus en cours/],
    [{ status: 'ERASED' as const, open: false }, 'Réponses effacées'],
  ])('explains why nothing can be answered %#', async (state, text) => {
    replies[`get ${BASE}/me/app-1`] = { data: mine(state) };
    show();
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('says when there is no interview', async () => {
    replies[`get ${BASE}/me/app-1`] = { status: 404 };
    show();
    expect(await screen.findByText('Aucun premier entretien pour cette candidature')).toBeInTheDocument();
  });

  it('is reached from the application', () => {
    const { rerender } = renderAt(<MyFirstInterviewNotice applicationId="app-1" interviews={[talking()]} />);
    expect(screen.getByRole('link', { name: 'Reprendre l’entretien' })).toHaveAttribute('href', '/candidate/first-interview/app-1');
    rerender(<span />);
  });
});

describe('review by the company (FE-AIINT-03)', () => {
  const show = () => renderAt(<FirstInterviewPage />, { route: '/recruiter/first-interviews/app-1', path: '/recruiter/first-interviews/:applicationId', account: makeAccount('RECRUITER') });

  it('shows the answers with their notes, and saves an opinion', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:voix', revokeObjectURL: () => undefined }));
    show();
    expect(await screen.findByRole('heading', { name: 'Premier entretien de Amira Trabelsi' })).toBeInTheDocument();
    const experience = within(screen.getByRole('region', { name: 'Expérience' }));
    expect(experience.getByText('Réponse partielle')).toBeInTheDocument();
    expect(experience.getByText('Il manque : une situation précise.')).toBeInTheDocument();
    expect(experience.getByText('Dans une banque.')).toBeInTheDocument();
    replies[`get ${BASE}/app-1/recordings/1`] = { status: 404 };
    await user.click(experience.getByRole('button', { name: 'Écouter la réponse' }));
    expect(await experience.findByRole('alert')).toBeInTheDocument();
    replies[`get ${BASE}/app-1/recordings/1`] = { data: new Blob(['voix']) };
    await user.click(experience.getByRole('button', { name: 'Écouter la réponse' }));
    expect(await experience.findByLabelText('Enregistrement de la réponse')).toHaveAttribute('src', 'blob:voix');

    await user.click(screen.getByRole('button', { name: 'Motivation : 4 sur 5' }));
    await user.click(screen.getByRole('button', { name: 'Enregistrer mon avis' }));
    expect(screen.getByText('Notez chaque critère de 1 à 5.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Expérience : 3 sur 5' }));
    replies[`put ${BASE}/app-1/review`] = { data: team({ review: { ratings: { Motivation: 4, Expérience: 3 }, comment: null, reviewedBy: 'r', reviewedAt: later } }) };
    await user.click(screen.getByRole('button', { name: 'Enregistrer mon avis' }));
    expect(await screen.findByRole('button', { name: 'Modifier mon avis' })).toBeInTheDocument();
    expect(sentBody(last('put', `${BASE}/app-1/review`))).toEqual({ ratings: { Motivation: 4, Expérience: 3 }, comment: null });
  });

  it('waits for the notes without hiding the answers', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    replies[`get ${BASE}/app-1`] = { data: team({ notes: null, notesPending: true }) };
    show();
    expect(await screen.findByText(/Les notes par critère se préparent/)).toBeInTheDocument();
    expect(screen.getByText('Dans une banque.')).toBeInTheDocument();
    replies[`get ${BASE}/app-1`] = { data: team() };
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(await screen.findByText('Réponse partielle')).toBeInTheDocument();
  });

  it.each([
    [team({ mode: 'WITHOUT_AI', notes: null }), /choisi de répondre sans IA/],
    [team({ status: 'ERASED' }), 'Réponses effacées'],
    [team({ status: 'INVITED' }), 'Entretien pas encore terminé'],
    [team({ anonymous: true }), /Recrutement anonyme/],
  ])('explains each state %#', async (data, text) => {
    replies[`get ${BASE}/app-1`] = { data };
    show();
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('says when it is not theirs', async () => {
    replies[`get ${BASE}/app-1`] = { status: 403 };
    show();
    expect(await screen.findByText('Entretien introuvable')).toBeInTheDocument();
  });

  it('invites one candidate, or the selection, from the list', async () => {
    const user = userEvent.setup();
    Object.assign(replies, {
      'get /applications': { data: [makeApplication({ id: 'app-1', candidateId: 'c1', status: 'IN_REVIEW' }), makeApplication({ id: 'app-2', candidateId: 'c1', status: 'IN_REVIEW' })] },
      'get /jobs/job-1/test/results': { data: [] },
      'get /applications/human-reviews': { data: [] },
      'get /applications/message-templates': { data: [] },
      'get /applications/pipelines/jobs/job-1': { status: 404 },
      'get /applications/app-1/messages': { data: { open: true, messages: [] } },
      'get /applications/app-2/messages': { data: { open: true, messages: [] } },
      'get /applications/app-1/notes': { data: [] },
      'get /applications/app-2/notes': { data: [] },
      [`get ${BASE}/jobs/job-1`]: { data: [summary()] },
      [`get ${BASE}/jobs/job-1/announcement`]: { data: { enabled: true, questions: 2, daysToAnswer: 7, retentionDays: 90 } },
      [`post ${BASE}/jobs/job-1/invitations`]: { data: { invited: [], failed: [{ applicationId: 'app-2', error: 'Déjà invité' }] } },
    });
    renderAt(<CandidateRankingPage />, { route: '/recruiter/jobs/job-1/candidates?id=app-1', path: '/recruiter/jobs/:jobId/candidates', account: makeAccount('RECRUITER') });
    expect(await screen.findByRole('link', { name: 'Lire les réponses' })).toHaveAttribute('href', '/recruiter/first-interviews/app-1');
    await user.click(screen.getAllByRole('row')[2]);
    await user.click(await screen.findByRole('button', { name: 'Inviter au premier entretien' }));
    expect(await screen.findByText('Déjà invité')).toBeInTheDocument();
    replies[`post ${BASE}/jobs/job-1/invitations`] = { data: { invited: [summary({ applicationId: 'app-2', status: 'INVITED', mode: null })], failed: [] } };
    await user.click(screen.getAllByRole('checkbox')[2]);
    await user.selectOptions(screen.getByLabelText('Action'), 'Inviter au premier entretien');
    await user.click(screen.getByRole('button', { name: 'Inviter 1 candidat' }));
    expect((await screen.findAllByText('Invité au premier entretien')).length).toBeGreaterThan(0);
    expect(sentBody(last('post', `${BASE}/jobs/job-1/invitations`))).toEqual({ applicationIds: ['app-2'] });
  });
});
