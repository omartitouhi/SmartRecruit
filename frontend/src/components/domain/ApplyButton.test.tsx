import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applicationsApi } from '../../api/applications';
import { HttpError } from '../../lib/errors';
import { makeAccount, makeApplication } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import type { ScreeningQuestion } from '../../types';
import { ApplyButton } from './ApplyButton';

vi.mock('../../api/applications', async (original) => ({
  ...(await original<typeof import('../../api/applications')>()),
  applicationsApi: {
    apply: vi.fn(),
    mine: vi.fn(),
    forJob: vi.fn(),
    updateStatus: vi.fn(),
    withdraw: vi.fn(),
    matchPreview: vi.fn(),
    skillGap: vi.fn(),
    coverLetter: vi.fn(),
  },
}));

const api = vi.mocked(applicationsApi);
const show = () =>
  renderAt(<ApplyButton jobId="job-1" />, { route: '/candidate/jobs/job-1', account: makeAccount('CANDIDATE') });

beforeEach(() => {
  vi.resetAllMocks();
  api.mine.mockResolvedValue([]);
});

describe('ApplyButton', () => {
  it('sends the application, confirms with a toast and becomes "Candidature envoyée"', async () => {
    const user = userEvent.setup();
    api.apply.mockResolvedValue(makeApplication({ id: 'new-app' }));
    show();
    await user.click(await screen.findByRole('button', { name: 'Postuler' }));

    expect(api.apply).toHaveBeenCalledWith('job-1');
    expect(await screen.findByRole('button', { name: 'Candidature envoyée' })).toBeDisabled();
    expect(screen.getByText('Candidature envoyée.', { selector: '.toast' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Suivre ma candidature' })).toHaveAttribute('href', '/candidate/applications?id=new-app');
    expect(screen.queryByRole('button', { name: 'Postuler' })).not.toBeInTheDocument();
  });

  it('shows "Candidature envoyée" straight away when the candidate already applied', async () => {
    api.mine.mockResolvedValue([makeApplication({ status: 'IN_REVIEW' })]);
    show();
    expect(await screen.findByRole('button', { name: 'Candidature envoyée' })).toBeDisabled();
    expect(screen.getByText('En revue')).toBeInTheDocument();
  });

  it('offers to apply again after a withdrawal', async () => {
    api.mine.mockResolvedValue([makeApplication({ status: 'WITHDRAWN' })]);
    show();
    expect(await screen.findByRole('button', { name: 'Postuler' })).toBeEnabled();
  });

  it('ignores applications to other offers', async () => {
    api.mine.mockResolvedValue([makeApplication({ jobId: 'other-job' })]);
    show();
    expect(await screen.findByRole('button', { name: 'Postuler' })).toBeEnabled();
  });

  it('explains a 409 (already applied or closed) and refreshes the state', async () => {
    const user = userEvent.setup();
    api.apply.mockRejectedValue(new HttpError(409, 'Vous avez déjà postulé à cette offre.'));
    show();
    await user.click(await screen.findByRole('button', { name: 'Postuler' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Vous avez déjà postulé à cette offre.');
    await waitFor(() => expect(api.mine).toHaveBeenCalledTimes(2));
  });

  it('redirects to the profile with an explanation on a 422 (profile incomplete or no CV)', async () => {
    const user = userEvent.setup();
    api.apply.mockRejectedValue(new HttpError(422));
    show();
    await user.click(await screen.findByRole('button', { name: 'Postuler' }));

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/candidate/profile'));
    expect(screen.getByTestId('state')).toHaveTextContent('Complétez votre profil et déposez votre CV');
  });

  it('shows any other failure inline and lets the candidate retry', async () => {
    const user = userEvent.setup();
    api.apply.mockRejectedValueOnce(new HttpError(503));
    show();
    await user.click(await screen.findByRole('button', { name: 'Postuler' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('momentanément indisponible');
    expect(screen.getByRole('button', { name: 'Postuler' })).toBeEnabled();
  });
});

describe('ApplyButton with a cover letter (EXT-APP-01)', () => {
  it('sends the optional letter with the application', async () => {
    const user = userEvent.setup();
    api.apply.mockResolvedValue(makeApplication({ id: 'new-app', coverLetter: 'Motivée.' }));
    show();
    await user.click(await screen.findByRole('button', { name: 'Joindre une lettre de motivation' }));
    await user.type(screen.getByLabelText('Lettre de motivation (facultative)'), '  Motivée.  ');
    await user.click(screen.getByRole('button', { name: 'Postuler avec ma lettre' }));

    expect(api.apply).toHaveBeenCalledWith('job-1', 'Motivée.');
    expect(await screen.findByRole('button', { name: 'Candidature envoyée' })).toBeDisabled();
  });

  it('applies without a letter once it is removed, and counts the characters', async () => {
    const user = userEvent.setup();
    api.apply.mockResolvedValue(makeApplication());
    show();
    await user.click(await screen.findByRole('button', { name: 'Joindre une lettre de motivation' }));
    await user.type(screen.getByLabelText('Lettre de motivation (facultative)'), 'Bonjour');
    expect(screen.getByText(/7 \/ 5.000 caractères/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retirer la lettre' }));
    expect(screen.queryByLabelText('Lettre de motivation (facultative)')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Postuler' }));
    expect(api.apply).toHaveBeenCalledWith('job-1');
  });

  it('shows a 409 for an offer past its deadline', async () => {
    const user = userEvent.setup();
    api.apply.mockRejectedValue(new HttpError(409, 'La date limite de candidature est dépassée.'));
    show();
    await user.click(await screen.findByRole('button', { name: 'Postuler' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('La date limite de candidature est dépassée.');
  });
});

describe('ApplyButton with an AI draft (FE-APP-06)', () => {
  const draft = (letter: string) => ({ letter }) as Awaited<ReturnType<typeof applicationsApi.coverLetter>>;
  const field = () => screen.getByLabelText('Lettre de motivation (facultative)');
  const generate = () => fireEvent.click(screen.getByRole('button', { name: 'Générer avec l’IA' }));
  const write = async () => fireEvent.click(await screen.findByRole('button', { name: 'Joindre une lettre de motivation' }));

  it('writes a draft, cut at the maximum length, and asks before replacing a text', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    api.coverLetter.mockResolvedValue(draft('x'.repeat(5001)));
    show();
    await write();
    generate();
    await waitFor(() => expect(field()).toHaveValue('x'.repeat(5000)));
    expect(api.coverLetter).toHaveBeenCalledWith('candidate-id', 'job-1');
    expect(confirm).not.toHaveBeenCalled();

    fireEvent.change(field(), { target: { value: 'Mon texte' } });
    generate();
    expect(confirm).toHaveBeenCalledWith('Remplacer votre lettre par un brouillon ?');
    expect(field()).toHaveValue('Mon texte');
    confirm.mockReturnValue(true);
    api.coverLetter.mockResolvedValue(draft('Nouveau'));
    generate();
    await waitFor(() => expect(field()).toHaveValue('Nouveau'));
    confirm.mockRestore();
  });

  it('explains why no draft can be written', async () => {
    api.coverLetter.mockRejectedValue(new HttpError(422, 'Déposez d’abord votre CV.'));
    show();
    await write();
    generate();
    expect(await screen.findByRole('alert')).toHaveTextContent('Déposez d’abord votre CV.');
    expect(field()).toHaveValue('');
  });
});

describe('ApplyButton with screening questions (FE-JOB-14)', () => {
  const question = (overrides: Partial<ScreeningQuestion>): ScreeningQuestion => ({
    id: 'q1', text: 'Avez-vous le permis ?', type: 'YES_NO', options: [], required: true, expectedAnswer: null, ...overrides,
  });
  const questions = [
    question({}),
    question({ id: 'q2', text: 'Quel préavis ?', type: 'CHOICE', options: ['Aucun', '1 mois'], required: false }),
    question({ id: 'q3', text: 'Pourquoi nous ?', type: 'TEXT', required: false }),
  ];
  const onStatus = vi.fn();
  const showWith = (list: ScreeningQuestion[]) =>
    renderAt(<ApplyButton jobId="job-1" questions={list} onStatus={onStatus} />, { route: '/candidate/jobs/job-1', account: makeAccount('CANDIDATE') });
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  it('asks the questions first, requires the mandatory ones and sends the answers given', async () => {
    api.apply.mockResolvedValue(makeApplication({ status: 'RECEIVED' }));
    showWith(questions);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Postuler' })).toBeEnabled());
    click('Postuler');
    expect(api.apply).not.toHaveBeenCalled();
    click('Envoyer ma candidature');
    expect(await screen.findByRole('alert')).toHaveTextContent('Répondez à la question : Avez-vous le permis ?');
    expect(api.apply).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Avez-vous le permis ?'), { target: { value: 'YES' } });
    fireEvent.change(screen.getByLabelText('Quel préavis ? (facultatif)'), { target: { value: '1 mois' } });
    fireEvent.change(screen.getByLabelText('Pourquoi nous ? (facultatif)'), { target: { value: '  ' } });
    click('Envoyer ma candidature');
    expect(await screen.findByRole('button', { name: 'Candidature envoyée' })).toBeDisabled();
    expect(api.apply).toHaveBeenCalledWith('job-1', undefined, [
      { questionId: 'q1', answer: 'YES' },
      { questionId: 'q2', answer: '1 mois' },
    ]);
    expect(onStatus).toHaveBeenCalledWith('RECEIVED');
  });

  it('sends no answers when every optional question is left empty', async () => {
    api.apply.mockResolvedValue(makeApplication());
    showWith([question({ required: false })]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Postuler' })).toBeEnabled());
    click('Postuler');
    click('Envoyer ma candidature');
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith('job-1'));
  });
});
