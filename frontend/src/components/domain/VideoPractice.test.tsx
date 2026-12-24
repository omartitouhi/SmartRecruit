import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { coachingApi, type VideoAnswerFeedback } from '../../api/coaching';
import { HttpError } from '../../lib/errors';
import { PracticePage } from '../../pages/candidate/PracticePage';
import { stubMedia } from '../../test/media';
import { renderAt } from '../../test/render';

const recorder = vi.hoisted(() => ({ stop: vi.fn(async () => new Blob(['wav'])), cancel: vi.fn() }));
vi.mock('../../lib/recorder', async (original) => ({
  ...(await original<typeof import('../../lib/recorder')>()),
  record: () => recorder,
  captureFrame: () => 'jpeg',
}));

const presence = { faceVisible: true, centered: true, lookingAtCamera: false, lighting: 'GOOD', tidyBackground: true } as const;
const feedback = (question: string, change: Partial<VideoAnswerFeedback> = {}): VideoAnswerFeedback => ({
  question, score: 60, strengths: ['Exemple précis.'], improvements: ['Donnez un résultat.'], followUp: null, presence, engine: 'lfm3-vl', ...change,
});
const status = vi.spyOn(coachingApi, 'videoStatus');
const transcribe = vi.spyOn(coachingApi, 'transcribe');
const answer = vi.spyOn(coachingApi, 'videoAnswer');

describe('video simulation (FE-INT-07)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubMedia();
    vi.spyOn(coachingApi, 'practice').mockResolvedValue([
      { category: 'TECHNIQUE', question: 'Parlez-moi de Java.', skills: ['Java'] },
      { category: 'EXPERIENCE', question: 'Un projet marquant ?', skills: [] },
    ]);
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
      .mockResolvedValueOnce(feedback('Parlez-moi de Java.', { followUp: 'Quel était votre rôle ?' }))
      .mockResolvedValueOnce(feedback('Quel était votre rôle ?', { score: 40 }))
      .mockResolvedValueOnce(feedback('Un projet marquant ?', { score: 80 }));
    const user = await start();
    expect(await screen.findByText('Parlez-moi de Java.')).toBeInTheDocument();
    await done(user);
    expect(await screen.findByText('Quel était votre rôle ?')).toBeInTheDocument();
    expect(answer).toHaveBeenCalledWith('job', {
      question: 'Parlez-moi de Java.', skills: ['Java'], answer: 'J’ai migré un service.', frame: 'jpeg', followUpAllowed: true,
    });
    await done(user);
    await screen.findByText('Un projet marquant ?');
    // No follow-up on a follow-up.
    expect(answer.mock.calls[1][1].followUpAllowed).toBe(false);
    await done(user);
    expect(await screen.findByRole('heading', { name: 'Votre bilan' })).toHaveFocus();
    expect(screen.getByText('60', { selector: '.serif' })).toBeInTheDocument();
    expect(screen.getByText(/Regardez la caméra plutôt que l’écran/)).toBeInTheDocument();
    expect(screen.getByText(/mots par minute/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Recommencer' }));
    expect(await screen.findByRole('button', { name: 'Commencer l’entretien' })).toBeInTheDocument();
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
