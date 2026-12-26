import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { callNotesApi, type TeamCallNotes } from '../../api/callNotes';
import { applicationsApi } from '../../api/applications';
import { candidatesApi } from '../../api/candidates';
import { HttpError } from '../../lib/errors';
import { suggestedOpinion } from '../../lib/callNotes';
import { summarizeEvaluations } from '../../lib/evaluation';
import { makeAccount } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import { CallNotesPage } from './CallNotesPage';

const quote = { text: 'J’ai ajouté un cache.', passage: 'p2' };
const draft: NonNullable<TeamCallNotes['draft']> = {
  points: [{ question: 'Et ensuite ?', summary: 'A ajouté un cache.', quote }, { question: null, summary: null, quote: { text: 'Je veux apprendre.', passage: 'p3' } }],
  criteria: [{ key: 'TECHNICAL_SKILLS', label: 'Compétences techniques', evidence: [quote] }, { key: 'COMMUNICATION', label: 'Communication', evidence: [] }],
  asked: [{ text: 'Y a-t-il des astreintes ?', passage: 'p3' }],
  leftOut: 2, engine: 'rules', preparedAt: '2026-12-20T11:00:00Z', passages: 3,
};
const notes = (change: Partial<TeamCallNotes> = {}): TeamCallNotes => ({
  applicationId: 'app', round: 1, current: true, jobId: 'job', candidateId: 'cand', jobTitle: 'Développeur backend', status: 'AGREED',
  agreedAt: '2026-12-20T10:00:00Z', deleteAfter: '2027-06-18T10:00:00Z',
  passages: [
    { id: 'p1', candidate: false, text: 'Et ensuite ?', saidAt: '2026-12-20T10:01:00Z' },
    { id: 'p2', candidate: true, text: 'J’ai ajouté un cache.', saidAt: '2026-12-20T10:02:00Z' },
    { id: 'p3', candidate: true, text: 'Je veux apprendre. Y a-t-il des astreintes ?', saidAt: '2026-12-20T10:03:00Z' },
  ],
  draft, draftPending: false, outdated: false, ...change,
});
const read = vi.spyOn(callNotesApi, 'ofApplication');
const prepare = vi.spyOn(callNotesApi, 'prepareDraft');
const show = () => renderAt(<CallNotesPage />, { route: '/recruiter/interview-notes/app?round=1', path: '/recruiter/interview-notes/:applicationId', account: makeAccount('RECRUITER') });

beforeEach(() => {
  vi.clearAllMocks();
  read.mockResolvedValue(notes());
  prepare.mockResolvedValue(undefined);
  vi.spyOn(candidatesApi, 'getCandidate').mockRejectedValue(new HttpError(404));
  vi.spyOn(applicationsApi, 'evaluations').mockResolvedValue(summarizeEvaluations('app', []));
  Element.prototype.scrollIntoView = vi.fn();
});

describe('notes of an interview (FE-NOTES-02)', () => {
  it('shows the points and the quotes, and leads to the passage', async () => {
    const user = userEvent.setup();
    show();
    expect(await screen.findByText('A ajouté un cache.')).toBeInTheDocument();
    expect(read).toHaveBeenCalledWith('app', 1);
    expect(screen.getByText(/Rien trouvé/)).toBeInTheDocument();
    expect(screen.getByText(/vie privée laissées hors du résumé.* : 2/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Questions du candidat' })).getByText('Y a-t-il des astreintes ?')).toBeInTheDocument();
    await user.click(screen.getAllByRole('link', { name: 'Voir dans l’échange' })[0]);
    expect(document.getElementById('passage-p2')).toHaveAttribute('data-shown', 'true');
    // Two passages of the same person in a row are one turn.
    expect(within(screen.getByRole('region', { name: 'L’échange' })).getAllByRole('listitem')).toHaveLength(2);
  });

  it('starts the opinion from the draft, never the scores nor the recommendation', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Évaluer l’entretien' }));
    expect(screen.getByLabelText('Avis')).toHaveValue('- A ajouté un cache.\n- « Je veux apprendre. »');
    expect(screen.getByText(/L’avis reprend le résumé de l’IA/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { pressed: false }).length).toBe(4 * 5 + 3);
    await user.type(screen.getByLabelText('Avis'), ' Oui.');
    expect(screen.queryByText(/L’avis reprend le résumé de l’IA/)).not.toBeInTheDocument();
  });

  it('asks for a draft, then waits for it', async () => {
    read.mockResolvedValue(notes({ draft: null }));
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Préparer le résumé' }));
    expect(prepare).toHaveBeenCalledWith('app', 1);
    expect(await screen.findByText(/Le résumé se prépare/)).toBeInTheDocument();
    read.mockResolvedValue(notes());
    await waitFor(() => expect(screen.getByText('A ajouté un cache.')).toBeInTheDocument(), { timeout: 7000 });
  }, 10_000);

  it('offers a new draft when more was said, and says why it failed', async () => {
    read.mockResolvedValue(notes({ outdated: true, current: false }));
    prepare.mockRejectedValue(new HttpError(503, 'Service coupé'));
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Refaire le résumé' }));
    expect(await screen.findByText('Service coupé')).toBeInTheDocument();
    // A past round is read only.
    expect(screen.queryByRole('button', { name: 'Évaluer l’entretien' })).not.toBeInTheDocument();
  });

  it('explains empty, erased, missing and unreachable notes', async () => {
    read.mockResolvedValue(notes({ passages: [], draft: null }));
    const { unmount } = show();
    expect(await screen.findByText('Rien n’a encore été noté')).toBeInTheDocument();
    unmount();
    read.mockResolvedValue(notes({ passages: [], draft: null, status: 'ERASED' }));
    const erased = show();
    expect(await screen.findByText(/Le candidat a retiré son accord/)).toBeInTheDocument();
    erased.unmount();
    read.mockRejectedValue(new HttpError(404));
    const missing = show();
    expect(await screen.findByText('Notes introuvables')).toBeInTheDocument();
    missing.unmount();
    read.mockRejectedValue(new HttpError(503));
    show();
    expect(await screen.findByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
  });

  it('keeps whole lines only in the opinion', () => {
    const long = { ...draft, points: Array.from({ length: 30 }, () => ({ question: null, summary: 'x'.repeat(100), quote })) };
    const opinion = suggestedOpinion(long);
    expect(opinion.length).toBeLessThanOrEqual(2000);
    expect(opinion.split('\n').every((line) => line.length === 102)).toBe(true);
  });
});
