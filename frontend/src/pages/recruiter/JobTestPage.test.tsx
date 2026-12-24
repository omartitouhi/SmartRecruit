import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testsApi } from '../../api/jobExtras';
import { makeAccount, makeJob } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { TechnicalTest } from '../../types';
import { JobTestPage } from './JobTestPage';

const saved: TechnicalTest = {
  durationMinutes: 30,
  passScore: 70,
  skill: 'Java',
  questions: [{ text: 'Que fait final ?', options: ['Rien', 'Constante', 'Boucle'], correct: 2 }],
};
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string) => calls.filter((c) => c.method === method && c.url === '/jobs/job-1/test');
const show = () => renderAt(<JobTestPage />, { route: '/recruiter/jobs/job-1/test', path: '/recruiter/jobs/:jobId/test', account: makeAccount('RECRUITER') });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  routes = {
    'get /jobs/job-1': { data: makeJob() },
    'get /jobs/job-1/test': { data: saved },
    'get /jobs/job-1/test/results': { data: [] },
  };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('technical test of an offer (FE-JOB-12)', () => {
  it('starts from an empty test and says what is missing', async () => {
    vi.spyOn(testsApi, 'get').mockResolvedValue(null); // the 404 of an offer without a test
    routes['put /jobs/job-1/test'] = { data: saved };
    show();
    await screen.findByLabelText('Durée (minutes)');
    expect(screen.queryByRole('button', { name: 'Supprimer le test' })).not.toBeInTheDocument();
    click('Enregistrer le test');
    expect(screen.getByRole('alert')).toHaveTextContent('Question 1 : complétez la question et toutes ses réponses.');
    type('Durée (minutes)', '');
    click('Enregistrer le test');
    expect(screen.getByRole('alert')).toHaveTextContent('La durée va de 1 à 180 minutes.');
    type('Durée (minutes)', '25');
    type('Note minimale (%)', '101');
    click('Enregistrer le test');
    expect(screen.getByRole('alert')).toHaveTextContent('La note minimale va de 0 à 100.');
    expect(sent('put')).toHaveLength(0);

    type('Note minimale (%)', '50');
    type('Compétence évaluée', 'Kubernetes');
    type('Question', 'Un pod ?');
    type('Réponse 1', 'Conteneurs');
    type('Réponse 2', 'Réseau');
    fireEvent.click(screen.getByRole('radio', { name: 'Réponse 2 : bonne réponse' }));
    click('Enregistrer le test');
    expect(await screen.findByText('Test enregistré.')).toBeInTheDocument();
    expect(sentBody(sent('put')[0])).toEqual({
      durationMinutes: 25,
      passScore: 50,
      skill: 'Kubernetes',
      questions: [{ text: 'Un pod ?', options: ['Conteneurs', 'Réseau'], correct: 1 }],
    });
    expect(screen.getByRole('button', { name: 'Supprimer le test' })).toBeInTheDocument();
  });

  it('adds and removes questions and answers, keeping a valid right answer', async () => {
    routes['put /jobs/job-1/test'] = { status: 409, data: { message: 'Un candidat a commencé ce test.' } };
    show();
    expect(await screen.findByRole('radio', { name: 'Réponse 3 : bonne réponse' })).toBeChecked();
    click('Retirer la dernière réponse');
    expect(screen.getByRole('radio', { name: 'Réponse 2 : bonne réponse' })).toBeChecked();
    expect(screen.queryByRole('button', { name: 'Retirer la dernière réponse' })).not.toBeInTheDocument();
    for (let i = 0; i < 4; i++) click('Ajouter une réponse');
    expect(screen.queryByRole('button', { name: 'Ajouter une réponse' })).not.toBeInTheDocument();
    for (let i = 0; i < 4; i++) click('Retirer la dernière réponse');

    click('Ajouter une question');
    const second = within(screen.getByRole('group', { name: 'Question 2' }));
    fireEvent.click(second.getByRole('button', { name: 'Retirer la question' }));
    expect(screen.queryByRole('group', { name: 'Question 2' })).not.toBeInTheDocument();
    type('Compétence évaluée', '');

    click('Enregistrer le test');
    expect(await screen.findByRole('alert')).toHaveTextContent('Un candidat a commencé ce test.');
    expect(sentBody(sent('put')[0])).toEqual({
      ...saved,
      skill: null,
      questions: [{ text: 'Que fait final ?', options: ['Rien', 'Constante'], correct: 1 }],
    });
  });

  it('keeps a tested skill the offer no longer asks for', async () => {
    routes['get /jobs/job-1/test'] = { data: { ...saved, skill: 'Cobol' } };
    show();
    expect(await screen.findByLabelText('Compétence évaluée')).toHaveDisplayValue('Cobol');
  });

  it('asks before deleting the test, then goes back to an empty one', async () => {
    routes['delete /jobs/job-1/test'] = {};
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    show();
    await screen.findByLabelText('Question');
    click('Supprimer le test');
    expect(sent('delete')).toHaveLength(0);
    click('Supprimer le test');
    expect(await screen.findByText('Test supprimé.')).toBeInTheDocument();
    expect(screen.getByLabelText('Question')).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Supprimer le test' })).not.toBeInTheDocument();
  });

  it('is locked once a candidate started it', async () => {
    routes['get /jobs/job-1/test/results'] = { data: [{ candidateId: 'c1', state: 'IN_PROGRESS', score: null, passed: false, submittedAt: null }] };
    show();
    expect(await screen.findByRole('link', { name: 'classement' })).toHaveAttribute('href', '/recruiter/jobs/job-1/candidates');
    expect(screen.getByLabelText('Question')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Enregistrer le test' })).not.toBeInTheDocument();
  });

  it('retries a failed load', async () => {
    routes['get /jobs/job-1'] = { status: 503 };
    show();
    await screen.findByText('Service indisponible');
    routes['get /jobs/job-1'] = { data: makeJob() };
    click('Réessayer');
    await waitFor(() => expect(screen.getByLabelText('Question')).toHaveValue('Que fait final ?'));
  });
});
