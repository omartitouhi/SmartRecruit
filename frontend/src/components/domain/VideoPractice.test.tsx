import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { coachingApi, type NextQuestion, type VideoAnswerFeedback } from '../../api/coaching';
import { HttpError } from '../../lib/errors';
import { PracticePage } from '../../pages/candidate/PracticePage';
import { stubMedia } from '../../test/media';
import { renderAt } from '../../test/render';

const recorder = vi.hoisted(() => ({ stop: vi.fn(async () => new Blob(['wav'])), cancel: vi.fn(), original: () => new Blob(['voix']) }));
vi.mock('../../lib/recorder', async (original) => ({
  ...(await original<typeof import('../../lib/recorder')>()),
  record: () => recorder,
  captureFrame: () => 'jpeg',
}));

const presence = { faceVisible: true, centered: true, lookingAtCamera: false, lighting: 'GOOD', tidyBackground: true } as const;
const feedback = (question: string, change: Partial<VideoAnswerFeedback> = {}): VideoAnswerFeedback => ({
  question, score: 60, strengths: ['Exemple précis.'], improvements: ['Donnez un résultat.'], presence, engine: 'lfm3-vl', ...change,
});
const status = vi.spyOn(coachingApi, 'videoStatus');
const transcribe = vi.spyOn(coachingApi, 'transcribe');
const answer = vi.spyOn(coachingApi, 'videoAnswer');
const next = vi.spyOn(coachingApi, 'nextQuestion');
const PROJECT: NextQuestion = { category: 'EXPERIENCE', question: 'Un projet marquant ?', skills: [], followUp: false };

describe('video simulation (FE-INT-07)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubMedia();
    vi.spyOn(coachingApi, 'practice').mockResolvedValue([
      { category: 'TECHNIQUE', question: 'Parlez-moi de Java.', skills: ['Java'] },
      { category: 'EXPERIENCE', question: 'Un projet marquant ?', skills: [] },
    ]);
    vi.spyOn(coachingApi, 'practiceReport').mockImplementation(async (session) => ({
      ...session, id: null, jobTitle: 'Dev', createdAt: '2026-12-24T10:00:00Z', score: 60, previousScore: null, criteria: [], priorities: [], skillsToReview: [],
    }));
    next.mockReset().mockImplementation(async (_job, _options, said) => (said.some((e) => e.question === PROJECT.question) ? null : PROJECT));
    status.mockResolvedValue({ interviewer: true, speech: true });
    transcribe.mockResolvedValue({ text: 'J’ai migré un service.', durationSeconds: 30 });
  });

  async function start() {
    const user = userEvent.setup();
    renderAt(<PracticePage />, { route: '/candidate/practice/job', path: '/candidate/practice/:jobId' });
    await user.click(await screen.findByRole('button', { name: 'Préparer l’appel' }));
    const button = await screen.findByRole('button', { name: 'Commencer l’entretien' });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    return user;
  }
  const done = async (user: ReturnType<typeof userEvent.setup>) => {
    await waitFor(() => expect(screen.getByRole('button', { name: 'J’ai terminé' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'J’ai terminé' }));
  };

  it('listens, asks the follow-up, then gives the report', async () => {
    answer
      .mockResolvedValueOnce(feedback('Parlez-moi de Java.'))
      .mockResolvedValueOnce(feedback('Quel était votre rôle ?', { score: 40 }))
      .mockResolvedValueOnce(feedback('Un projet marquant ?', { score: 80 }));
    next.mockResolvedValueOnce({ category: 'TECHNIQUE', question: 'Quel était votre rôle ?', skills: ['Java'], followUp: true });
    const user = await start();
    expect(await screen.findByText('Parlez-moi de Java.')).toBeInTheDocument();
    await done(user);
    expect(await screen.findByText('Quel était votre rôle ?')).toBeInTheDocument();
    expect(answer).toHaveBeenCalledWith('job', {
      question: 'Parlez-moi de Java.', skills: ['Java'], followUp: false, answer: 'J’ai migré un service.', frame: 'jpeg',
    }, undefined);
    expect(screen.getByText('· relance', { exact: false }).closest('p')).toHaveTextContent('Question 1 sur 2 · relance');
    await done(user);
    await screen.findByText('Un projet marquant ?');
    // Each question is chosen from the whole interview.
    expect(next.mock.calls[1][2].map((e) => [e.question, e.answer, e.followUp])).toEqual([
      ['Parlez-moi de Java.', 'J’ai migré un service.', false],
      ['Quel était votre rôle ?', 'J’ai migré un service.', true],
    ]);
    await done(user);
    const report = await screen.findByRole('heading', { name: 'Votre bilan' });
    // The focus moves in an effect, just after the title appears.
    await waitFor(() => expect(report).toHaveFocus());
    expect(screen.getByText('60', { selector: '.serif' })).toBeInTheDocument();
    expect(screen.getByText(/Regardez la caméra plutôt que l’écran/)).toBeInTheDocument();
    expect(screen.getByText(/mots par minute/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Recommencer' }));
    expect(await screen.findByRole('button', { name: 'Préparer l’appel' })).toBeInTheDocument();
  });

  it('says when nothing was heard, then goes on in writing when speech is down', async () => {
    transcribe.mockResolvedValueOnce({ text: ' ', durationSeconds: 4 }).mockRejectedValueOnce(new HttpError(502, 'Transcription injoignable'));
    const user = await start();
    await done(user);
    expect(await screen.findByText(/Je n’ai rien entendu/)).toBeInTheDocument();
    expect(answer).not.toHaveBeenCalled();
    await done(user);
    expect(await screen.findByText('Transcription injoignable')).toBeInTheDocument();
    answer.mockResolvedValue(feedback('Parlez-moi de Java.'));
    await user.type(screen.getByLabelText('Votre réponse'), 'Dix ans de Java.');
    await done(user);
    await screen.findByText('Un projet marquant ?');
    expect(answer.mock.calls[0][1].answer).toBe('Dix ans de Java.');
    await user.click(screen.getByRole('button', { name: 'Terminer et voir mon bilan' }));
    expect(await screen.findByRole('heading', { name: 'Votre bilan' })).toBeInTheDocument();
  });

  it('keeps what was said when the next question fails, and has no report without an answer', async () => {
    next.mockRejectedValueOnce(new HttpError(503, 'Indisponible'));
    answer.mockResolvedValue(feedback('Parlez-moi de Java.'));
    const user = await start();
    await done(user);
    expect(await screen.findByText('Indisponible')).toBeInTheDocument();
    expect(screen.getByLabelText('Votre réponse')).toHaveValue('J’ai migré un service.');
    await user.click(screen.getByRole('button', { name: 'Quitter l’appel' }));
    expect(await screen.findByText(/Vous avez quitté l’appel avant de répondre/)).toBeInTheDocument();
    expect(coachingApi.practiceReport).not.toHaveBeenCalled();
  });

  it('works without the models: typed answers, no image sent, and questions can be skipped', async () => {
    status.mockResolvedValue({ interviewer: false, speech: false });
    answer.mockImplementation(async (_job, a) => feedback(a.question, { score: 0, presence: null, engine: 'rules', strengths: [] }));
    const user = await start();
    expect(await screen.findByLabelText('Votre réponse')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Passer la question' }));
    await screen.findByText('Un projet marquant ?');
    expect(answer.mock.calls[0][1]).toMatchObject({ answer: '', frame: null });
    await user.click(screen.getByRole('button', { name: 'Passer la question' }));
    expect(await screen.findByRole('heading', { name: 'Votre bilan' })).toBeInTheDocument();
    expect(screen.queryByText('À l’image et à l’oral')).not.toBeInTheDocument();
  });
});
