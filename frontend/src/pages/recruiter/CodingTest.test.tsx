import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newExercise } from '../../lib/exercises';
import { codeIn, typeCode } from '../../test/codeEditor';
import { makeAccount, makeJob } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { TechnicalTest } from '../../types';
import { CodeReviewPage } from './CodeReviewPage';
import { JobTestPage } from './JobTestPage';

const test: TechnicalTest = { durationMinutes: 60, passScore: 60, skill: null, questions: [], exercises: [newExercise()] };
let routes: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const sent = (url: string, method: string) => calls.filter((c) => c.method === method && c.url === url).map((c) => sentBody(c));
const box = () => within(screen.getByRole('group', { name: 'Exercice de code 1' }));
const caseBox = (n: number) => within(screen.getByRole('group', { name: `Cas ${n}` }));
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  routes = {
    'get /jobs/job-1': { data: makeJob() },
    'get /jobs/job-1/test': { data: test },
    'get /jobs/job-1/test/results': { data: [] },
  };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
});
afterEach(() => vi.restoreAllMocks());

describe('coding exercises of a test (FE-CODE-02)', () => {
  const show = async () => {
    renderAt(<JobTestPage />, { route: '/recruiter/jobs/job-1/test', path: '/recruiter/jobs/:jobId/test', account: makeAccount('RECRUITER') });
    await screen.findByRole('group', { name: 'Exercice de code 1' });
  };

  it('says what is missing, then saves the exercise with its hidden cases', async () => {
    routes['put /jobs/job-1/test'] = { data: test };
    await show();
    const refused = (text: string) => {
      click('Enregistrer le test');
      expect(screen.getByRole('alert')).toHaveTextContent(text);
    };
    refused('Exercice 1 : donnez un titre et un énoncé.');
    type(box().getByLabelText('Titre de l’exercice'), 'Somme');
    type(box().getByLabelText('Énoncé'), 'Affichez la somme.');
    type(box().getByLabelText('Points'), '30');
    refused('les points vont de 1 à 20.');
    type(box().getByLabelText('Points'), '10');
    fireEvent.click(box().getByLabelText('Python'));
    fireEvent.click(box().getByLabelText('JavaScript'));
    refused('choisissez au moins un langage.');
    fireEvent.click(box().getByLabelText('SQL'));
    refused('complétez le résultat attendu de chaque cas.');
    for (const n of [1, 2]) type(caseBox(n).getByLabelText('Résultat attendu'), String(n));
    fireEvent.click(caseBox(2).getByRole('checkbox'));
    refused('gardez au moins un cas caché');
    fireEvent.click(caseBox(2).getByRole('checkbox'));
    click('Ajouter un cas');
    fireEvent.click(caseBox(3).getByRole('button', { name: 'Retirer le cas' }));
    await typeCode('Code de départ SQL, exercice 1', 'SELECT');
    click('Enregistrer le test');
    await waitFor(() => expect(sent('/jobs/job-1/test', 'put')).toHaveLength(1));
    expect(sent('/jobs/job-1/test', 'put')[0]).toMatchObject({
      exercises: [{
        title: 'Somme', points: 10, languages: ['SQL'], starters: { SQL: 'SELECT' },
        cases: [{ input: '', expected: '1', hidden: false }, { input: '', expected: '2', hidden: true }],
      }],
    });
  });

  it('checks the cases with a solution, and fills only the results left empty', async () => {
    routes['post /jobs/tests/try'] = {
      data: ['3\n', '9\n'].map((stdout) => ({ status: 'OK', stdout, stderr: '', durationMs: 50, passed: null })),
    };
    await show();
    type(caseBox(1).getByLabelText('Entrée'), '1 2');
    type(caseBox(2).getByLabelText('Résultat attendu'), '8');
    await typeCode('Votre solution, exercice 1', 'print(3)');
    fireEvent.click(screen.getByText('Lancer sur tous les cas'));
    expect(await caseBox(1).findByText('Réussi')).toBeInTheDocument();
    expect(sent('/jobs/tests/try', 'post')).toEqual([{ language: 'PYTHON', code: 'print(3)', inputs: ['1 2', ''] }]);
    expect(caseBox(1).getByLabelText('Résultat attendu')).toHaveValue('3\n');
    expect(caseBox(2).getByLabelText('Résultat attendu')).toHaveValue('8');
    expect(caseBox(2).getByText('Résultat différent')).toBeInTheDocument();

    routes['post /jobs/tests/try'] = { status: 503 };
    fireEvent.click(screen.getByText('Lancer sur tous les cas'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('adds and removes an exercise', async () => {
    await show();
    click('Ajouter un exercice de code');
    const second = within(screen.getByRole('group', { name: 'Exercice de code 2' }));
    fireEvent.click(second.getByRole('button', { name: 'Retirer l’exercice' }));
    click('Retirer l’exercice');
    click('Enregistrer le test');
    expect(screen.getByRole('alert')).toHaveTextContent('Ajoutez au moins une question ou un exercice de code.');
  });
});

describe('code of a candidate (FE-CODE-03)', () => {
  const show = () => renderAt(<CodeReviewPage />, { route: '/recruiter/jobs/job-1/test/c1', path: '/recruiter/jobs/:jobId/test/:candidateId', account: makeAccount('RECRUITER') });

  it('shows the program and each hidden case', async () => {
    const answered = {
      exerciseId: 'e1', title: 'Somme', points: 5, language: 'PYTHON', code: 'print(3)',
      cases: [
        { input: '1 2', expected: '3', verdict: 'PASSED', output: '3', durationMs: 60 },
        { input: '5 5', expected: '10', verdict: 'WRONG', output: '3', durationMs: 61 },
        { input: '', expected: '0', verdict: 'TIMEOUT', output: '', durationMs: 8000 },
      ],
    };
    routes['get /jobs/job-1/test/results/c1'] = { data: [answered, { ...answered, exerciseId: 'e2', title: 'Tri', language: null, code: null, cases: [] }] };
    show();
    expect(await codeIn('Code rendu, exercice 1')).toBe('print(3)');
    expect(screen.getByText(/1 sur 3 cas cachés réussis/)).toBeInTheDocument();
    for (const verdict of ['Réussi', 'Résultat différent', 'Temps dépassé']) expect(screen.getByText(verdict)).toBeInTheDocument();
    expect(screen.getByText('Le candidat n’a pas répondu à cet exercice.')).toBeInTheDocument();
  });

  it('explains an empty test and a failure', async () => {
    routes['get /jobs/job-1/test/results/c1'] = { status: 500 };
    show();
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    routes['get /jobs/job-1/test/results/c1'] = { data: [] };
    fireEvent.click(retry);
    expect(await screen.findByText('Ce test n’a pas d’exercice de code')).toBeInTheDocument();
  });
});
