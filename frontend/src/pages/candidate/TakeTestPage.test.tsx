import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAccount } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { MyTest } from '../../types';
import { TakeTestPage } from './TakeTestPage';

const NOW = new Date('2026-10-10T09:00:00Z');
const mine = (overrides: Partial<MyTest> = {}): MyTest => ({
  jobId: 'job-1', durationMinutes: 20, questionCount: 2, passScore: 60, state: 'NOT_STARTED', expiresAt: null, score: null, ...overrides,
});
const running = {
  jobId: 'job-1',
  expiresAt: '2026-10-10T09:01:05Z',
  questions: [
    { id: 'q1', text: 'Que fait final ?', options: ['Rien', 'Empêche la réaffectation'] },
    { id: 'q2', text: 'Que renvoie 1 + 1 ?', options: ['2', '11'] },
  ],
};

let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const submits = () => calls.filter((c) => c.url === '/jobs/job-1/test/submit');
const show = () => renderAt(<TakeTestPage />, { route: '/candidate/tests/job-1', path: '/candidate/tests/:jobId', account: makeAccount('CANDIDATE') });
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Envoyer mes réponses' }));
const wait = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));

beforeEach(() => {
  // Only the clock of the quiz is faked: Testing Library keeps its own timeouts.
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: NOW });
  replies = {
    'get /jobs/tests/me': { data: [mine()] },
    'post /jobs/job-1/test/start': { data: running },
    'post /jobs/job-1/test/submit': { data: mine({ state: 'SUBMITTED', score: 100 }) },
  };
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function start(button = 'Commencer le test') {
  show();
  fireEvent.click(await screen.findByRole('button', { name: button }));
  await screen.findByRole('timer');
}

describe('technical test (FE-JOB-12)', () => {
  it('announces the rules, then sends the chosen answers and shows the score', async () => {
    show();
    expect(await screen.findByText(/2 questions à choix unique, 20 minutes. Note minimale : 60 %/)).toBeInTheDocument();
    expect(calls[0].params).toEqual({ jobIds: 'job-1' });
    fireEvent.click(screen.getByRole('button', { name: 'Commencer le test' }));
    expect(await screen.findByRole('timer')).toHaveTextContent('Temps restant : 1:05');

    fireEvent.click(screen.getByLabelText('Empêche la réaffectation'));
    fireEvent.click(screen.getByLabelText('11'));
    fireEvent.click(screen.getByLabelText('2'));
    send();
    expect(await screen.findByText('Votre note : 100 %')).toBeInTheDocument();
    expect(screen.getByText(/Vous avez réussi le test/)).toBeInTheDocument();
    expect(sentBody(submits()[0])).toEqual({ answers: { q1: 1, q2: 0 } });
  });

  it('asks before sending unanswered questions', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    replies['post /jobs/job-1/test/submit'] = { data: mine({ state: 'SUBMITTED', score: 50 }) };
    await start();
    fireEvent.click(screen.getByLabelText('Rien'));
    send();
    expect(confirm).toHaveBeenCalledWith('1 question sans réponse. Envoyer quand même ?');
    expect(submits()).toHaveLength(0);
    confirm.mockReturnValue(true);
    send();
    expect(await screen.findByText(/La note minimale était de 60 %/)).toBeInTheDocument();
  });

  it('counts down and sends what is answered, once, when the time is up', async () => {
    await start();
    fireEvent.click(screen.getByLabelText('Rien'));
    expect(screen.getByRole('timer')).not.toHaveClass('countdown--low');
    await wait(6);
    expect(screen.getByRole('timer')).toHaveTextContent('Temps restant : 0:59');
    expect(screen.getByRole('timer')).toHaveClass('countdown--low');

    replies['post /jobs/job-1/test/submit'] = { status: 409, data: { message: 'Le temps imparti est écoulé.' } };
    await wait(60);
    expect(await screen.findByText('Le temps imparti est écoulé.')).toBeInTheDocument();
    expect(sentBody(submits()[0])).toEqual({ answers: { q1: 0 } });
    expect(screen.getByRole('timer')).toHaveTextContent('0:00');
    expect(screen.getByLabelText('Rien')).toBeDisabled();
    await wait(5);
    expect(submits()).toHaveLength(1);
  });

  it('keeps the answers when sending fails, so that they can be sent again', async () => {
    replies['post /jobs/job-1/test/submit'] = { status: 503 };
    await start();
    fireEvent.click(screen.getByLabelText('Rien'));
    fireEvent.click(screen.getByLabelText('2'));
    send();
    expect(await screen.findByRole('alert')).toHaveTextContent('momentanément indisponible');
    expect(screen.getByLabelText('Rien')).toBeChecked();
    replies['post /jobs/job-1/test/submit'] = { data: mine({ state: 'SUBMITTED', score: 80 }) };
    send();
    expect(await screen.findByText('Votre note : 80 %')).toBeInTheDocument();
  });

  it('resumes a test in progress and explains a refused start', async () => {
    replies['get /jobs/tests/me'] = { data: [mine({ state: 'IN_PROGRESS' })] };
    replies['post /jobs/job-1/test/start'] = { status: 403, data: { message: 'Postulez d’abord à cette offre.' } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Reprendre le test' }));
    expect(await screen.findByText('Postulez d’abord à cette offre.')).toBeInTheDocument();
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
  });

  it('gives no second attempt once sent or expired', async () => {
    replies['get /jobs/tests/me'] = { data: [mine({ state: 'EXPIRED' })] };
    const first = show();
    expect(await screen.findByText('Temps écoulé')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    first.unmount();
    replies['get /jobs/tests/me'] = { data: [mine({ state: 'SUBMITTED', score: null })] };
    show();
    expect(await screen.findByText(/La note minimale était de 60 %/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says when the offer has no test, and offers a retry on a failure', async () => {
    replies['get /jobs/tests/me'] = { status: 500 };
    show();
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    replies['get /jobs/tests/me'] = { data: [] };
    fireEvent.click(retry);
    expect(await screen.findByText('Cette offre n’a pas de test')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'Mes candidatures' })).toHaveLength(2));
  });
});
