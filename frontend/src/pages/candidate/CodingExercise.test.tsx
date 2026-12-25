import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { codeIn, typeCode } from '../../test/codeEditor';
import { makeAccount } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { MyTest, RunningTest } from '../../types';
import { TakeTestPage } from './TakeTestPage';

const mine = (overrides: Partial<MyTest> = {}): MyTest => ({
  jobId: 'job-1', durationMinutes: 60, questionCount: 0, exerciseCount: 1, passScore: 60, state: 'NOT_STARTED', expiresAt: null, score: null, ...overrides,
});
const running: RunningTest = {
  jobId: 'job-1',
  expiresAt: '2099-01-01T00:00:00Z',
  questions: [],
  exercises: [{
    id: 'e1', title: 'Somme', statement: 'Affichez la somme.', points: 5, languages: ['PYTHON', 'JAVASCRIPT'],
    starters: { PYTHON: 'numbers = input()\n' }, examples: [{ input: '1 2', expected: '3' }], hiddenCount: 3,
  }],
};
const outcome = { status: 'OK', stdout: '3\n', stderr: '', durationMs: 80, passed: true };
let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const to = (path: string) => calls.filter((c) => c.url === `/jobs/job-1/test/${path}`).map((c) => sentBody(c));
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

async function start() {
  const page = renderAt(<TakeTestPage />, { route: '/candidate/tests/job-1', path: '/candidate/tests/:jobId', account: makeAccount('CANDIDATE') });
  fireEvent.click(await screen.findByRole('button', { name: /le test$/ }));
  await screen.findByRole('heading', { name: 'Exercice 1. Somme' });
  return page;
}

beforeEach(() => {
  localStorage.clear();
  replies = {
    'get /jobs/tests/me': { data: [mine()] },
    'post /jobs/job-1/test/start': { data: running },
    'post /jobs/job-1/test/run': { data: [outcome] },
    'post /jobs/job-1/test/submit': { data: mine({ state: 'GRADING' }) },
  };
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('coding exercise (FE-CODE-01)', () => {
  it('runs on the examples and on an input of one’s own', async () => {
    await start();
    expect(await codeIn('Votre code, exercice 1')).toBe('numbers = input()\n');
    expect(screen.getByText(/3 cas cachés/)).toBeInTheDocument();
    await typeCode('Votre code, exercice 1', 'print(3)');
    click('Lancer sur les exemples');
    expect(await screen.findByText('Réussi')).toBeInTheDocument();
    expect(to('run')[0]).toEqual({ answer: { exerciseId: 'e1', language: 'PYTHON', code: 'print(3)' } });

    replies['post /jobs/job-1/test/run'] = { data: [{ ...outcome, status: 'ERROR', stdout: '', stderr: 'NameError', passed: null }] };
    fireEvent.change(screen.getByLabelText('Entrée du programme'), { target: { value: '7' } });
    fireEvent.click(screen.getByText('Lancer avec cette entrée'));
    expect(await screen.findByText('NameError')).toBeInTheDocument();
    expect(screen.getByText('Erreur')).toBeInTheDocument();
    expect(to('run')[1]).toMatchObject({ input: '7' });
  });

  it('shows the difference, and why a run is refused', async () => {
    replies['post /jobs/job-1/test/run'] = { data: [{ ...outcome, stdout: '4\n', passed: false }] };
    await start();
    click('Lancer sur les exemples');
    expect(await screen.findByText('Résultat différent')).toBeInTheDocument();
    replies['post /jobs/job-1/test/run'] = { status: 429, data: { message: 'Attendez la fin de l’exécution en cours' } };
    click('Lancer sur les exemples');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('Résultat différent')).not.toBeInTheDocument();
  });

  it('keeps a program per language and after a reload, and sends the chosen one', async () => {
    const first = await start();
    await typeCode('Votre code, exercice 1', 'print(3)');
    fireEvent.change(screen.getByLabelText('Langage'), { target: { value: 'JAVASCRIPT' } });
    await waitFor(async () => expect(await codeIn('Votre code, exercice 1')).toContain('readLine()'));
    await typeCode('Votre code, exercice 1', 'console.log(3)');
    first.unmount();

    await start();
    expect(await codeIn('Votre code, exercice 1')).toBe('console.log(3)');
    fireEvent.change(screen.getByLabelText('Langage'), { target: { value: 'PYTHON' } });
    await waitFor(async () => expect(await codeIn('Votre code, exercice 1')).toBe('print(3)'));

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    click('Envoyer mes réponses');
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(to('submit')).toEqual([{ answers: {}, code: [{ exerciseId: 'e1', language: 'PYTHON', code: 'print(3)' }] }]);
    expect(screen.getByText('Réponses envoyées')).toBeInTheDocument();
    expect(localStorage).toHaveLength(0);
    replies['get /jobs/tests/me'] = { data: [mine({ state: 'SUBMITTED', score: 100 })] };
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(screen.getByText('Votre note : 100 %')).toBeInTheDocument();
  });

  it('does not count untouched starter code as an answer', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await start();
    click('Envoyer mes réponses');
    expect(confirm).toHaveBeenCalledWith('1 exercice sans réponse. Envoyer quand même ?');
    await waitFor(() => expect(to('submit')).toEqual([{ answers: {}, code: [] }]));
  });
});
