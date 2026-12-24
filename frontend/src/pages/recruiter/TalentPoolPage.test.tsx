import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jobsApi } from '../../api/jobs';
import { sourcingApi, talentPoolApi, type RecommendedCandidate, type Talent } from '../../api/talents';
import { AddToPool } from '../../components/domain/AddToPool';
import { RecommendedCandidates } from '../../components/domain/RecommendedCandidates';
import { HttpError } from '../../lib/errors';
import { makeAccount, makeJob } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import type { CandidateSearchResult } from '../../types';
import { TalentPoolPage } from './TalentPoolPage';

vi.mock('../../api/talents', () => ({
  talentPoolApi: { lists: vi.fn(), create: vi.fn(), rename: vi.fn(), remove: vi.fn(), candidates: vi.fn(), put: vi.fn(), removeCandidate: vi.fn() },
  sourcingApi: { recommended: vi.fn(), invite: vi.fn() },
}));
vi.mock('../../api/jobs', async (original) => ({
  ...(await original<typeof import('../../api/jobs')>()),
  jobsApi: { search: vi.fn() },
}));

const pool = vi.mocked(talentPoolApi);
const sourcing = vi.mocked(sourcingApi);
const person = (id: string, firstName: string): CandidateSearchResult => ({
  id, firstName, lastName: 'Test', headline: 'Dev backend', location: 'Tunis', photoUrl: null, skills: [], targetTitles: [], availability: null,
});
const amira: Talent = { candidate: person('c1', 'Amira'), tags: ['senior'], addedAt: '2026-10-10T10:00:00Z' };
const bilel: Talent = { candidate: person('c2', 'Bilel'), tags: ['junior'], addedAt: '2026-10-11T10:00:00Z' };
const java = { id: 'l1', name: 'Java', candidates: 2, tags: ['junior', 'senior'] };
const account = makeAccount('RECRUITER');
const show = () => renderAt(<TalentPoolPage />, { route: '/recruiter/talent-pool', account });
const serverError = new HttpError(500, 'Panne');

beforeEach(() => {
  vi.resetAllMocks();
  pool.lists.mockResolvedValue([java]);
  pool.candidates.mockResolvedValue([amira, bilel]);
  vi.mocked(jobsApi.search).mockResolvedValue({
    content: [makeJob({ id: 'j1', title: 'Backend', status: 'PUBLISHED' }), makeJob({ id: 'j2', title: 'Brouillon', status: 'DRAFT' })],
    page: 0, size: 50, totalElements: 2, totalPages: 1,
  } as never);
});
afterEach(() => vi.restoreAllMocks());

describe('talent pool page (FE-COMP-07)', () => {
  it('filters by tag, edits tags and removes a candidate', async () => {
    const user = userEvent.setup();
    show();
    await user.selectOptions(await screen.findByLabelText('Tag'), 'senior');
    expect(screen.queryByText('Bilel Test')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Modifier les tags de Amira Test' }));
    await user.type(screen.getByLabelText('Tags de Amira Test'), 'Tunis{Enter}');
    pool.put.mockRejectedValueOnce(serverError).mockResolvedValue();
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument());
    expect(pool.put).toHaveBeenLastCalledWith('l1', 'c1', ['senior', 'Tunis']);

    pool.removeCandidate.mockRejectedValueOnce(serverError).mockResolvedValue();
    await user.click(screen.getByRole('button', { name: 'Retirer Amira Test de la liste' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retirer Amira Test de la liste' }));
    // Nobody has the filtered tag any more: the others come back.
    expect(await screen.findByText('Bilel Test')).toBeInTheDocument();
    expect(screen.queryByText('Amira Test')).not.toBeInTheDocument();
  });

  it('invites a candidate to one of the published offers', async () => {
    const user = userEvent.setup();
    sourcing.invite.mockRejectedValueOnce(new HttpError(409, 'Déjà invité.')).mockResolvedValue();
    show();
    const offers = await screen.findByLabelText('Inviter à postuler à');
    await within(offers).findByRole('option', { name: 'Backend' });
    expect(within(offers).queryByRole('option', { name: 'Brouillon' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Inviter/ })).not.toBeInTheDocument();
    await user.selectOptions(offers, 'j1');
    await user.click(screen.getByRole('button', { name: 'Inviter Amira Test à postuler' }));
    expect(await screen.findByText('Déjà invité.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Inviter Amira Test à postuler' }));
    expect(await screen.findByText('Invitation envoyée')).toBeInTheDocument();
    expect(sourcing.invite).toHaveBeenLastCalledWith('j1', 'c1');
  });

  it('creates, renames and deletes a list', async () => {
    const user = userEvent.setup();
    pool.lists.mockResolvedValue([]);
    pool.candidates.mockResolvedValue([]);
    pool.create.mockRejectedValueOnce(serverError).mockResolvedValue({ id: 'l2', name: 'Data', candidates: 0, tags: [] });
    show();
    expect(await screen.findByText('Aucune liste pour l’instant')).toBeInTheDocument();
    const create = screen.getByRole('button', { name: 'Créer la liste' });
    await user.click(create);
    expect(screen.getByRole('alert')).toHaveTextContent('Donnez un nom à la liste.');
    await user.type(screen.getByRole('textbox', { name: 'Nouvelle liste' }), 'Data');
    await user.click(create);
    await waitFor(() => expect(pool.create).toHaveBeenCalledTimes(1));
    await user.click(create);
    expect(await screen.findByText('Cette liste est vide')).toBeInTheDocument();

    const prompt = vi.spyOn(window, 'prompt').mockReturnValueOnce(null).mockReturnValue('Données');
    const rename = screen.getByRole('button', { name: 'Renommer' });
    await user.click(rename);
    expect(pool.rename).not.toHaveBeenCalled();
    pool.rename.mockRejectedValueOnce(serverError).mockResolvedValue();
    await user.click(rename);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(rename);
    expect(await screen.findByText('Données')).toBeInTheDocument();
    expect(prompt).toHaveBeenCalledTimes(3);

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    const remove = screen.getByRole('button', { name: 'Supprimer la liste' });
    await user.click(remove);
    expect(pool.remove).not.toHaveBeenCalled();
    pool.remove.mockRejectedValueOnce(serverError).mockResolvedValue();
    await user.click(remove);
    await waitFor(() => expect(pool.remove).toHaveBeenCalledTimes(1));
    await user.click(remove);
    expect(await screen.findByText('Aucune liste pour l’instant')).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(3);
  });

  it('switches between lists and reports a failure of either call', async () => {
    const user = userEvent.setup();
    pool.lists.mockResolvedValue([java, { id: 'l3', name: 'Python', candidates: 0, tags: [] }]);
    pool.candidates.mockImplementation(async (id) => {
      if (id === 'l3') throw serverError;
      return [amira];
    });
    const view = show();
    await user.click(await screen.findByRole('button', { name: /Python/ }));
    expect(await screen.findByRole('button', { name: /Réessayer/ })).toBeInTheDocument();
    view.unmount();
    pool.lists.mockRejectedValue(serverError);
    show();
    expect(await screen.findByRole('button', { name: /Réessayer/ })).toBeInTheDocument();
  });
});

describe('adding a candidate to the pool', () => {
  const open = async () => {
    const user = userEvent.setup();
    renderAt(<AddToPool candidateId="c1" name="Amira" />, { account });
    await user.click(screen.getByRole('button', { name: 'Ajouter au vivier' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ajouter' })).toBeEnabled());
    return user;
  };

  it('uses an existing list', async () => {
    pool.put.mockResolvedValue();
    const user = await open();
    await user.type(screen.getByLabelText('Tags'), 'senior{Enter}');
    await user.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(await screen.findByText('Amira est dans la liste « Java ».')).toBeInTheDocument();
    expect(pool.put).toHaveBeenCalledWith('l1', 'c1', ['senior']);
  });

  it('creates the new list only once when adding fails the first time', async () => {
    pool.create.mockResolvedValue({ id: 'l2', name: 'Data', candidates: 0, tags: [] });
    pool.put.mockRejectedValueOnce(serverError).mockResolvedValue();
    const user = await open();
    await user.selectOptions(screen.getByLabelText('Liste'), 'new');
    await user.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Donnez un nom à la nouvelle liste.');
    await user.type(screen.getByLabelText('Nom de la nouvelle liste'), 'Data');
    await user.click(screen.getByRole('button', { name: 'Ajouter' }));
    await waitFor(() => expect(pool.put).toHaveBeenCalledTimes(1));
    await user.click(await screen.findByRole('button', { name: 'Ajouter' }));
    expect(await screen.findByText('Amira est dans la liste « Data ».')).toBeInTheDocument();
    expect(pool.create).toHaveBeenCalledTimes(1);
  });

  it('can be cancelled, and says when the lists cannot be read', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: 'Annuler' }));
    pool.lists.mockRejectedValue(serverError);
    await user.click(screen.getByRole('button', { name: 'Ajouter au vivier' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});

describe('recommended candidates of an offer (FE-REC-04)', () => {
  const ranked: RecommendedCandidate[] = [
    { candidate: person('c1', 'Amira'), score: 88, matchedSkills: ['Java'], explanation: 'Très bon profil', invited: true },
    { candidate: person('c2', 'Bilel'), score: 60, matchedSkills: [], explanation: 'Correct', invited: false },
  ];
  const render = (status: 'PUBLISHED' | 'CLOSED' = 'PUBLISHED') => renderAt(<RecommendedCandidates job={makeJob({ id: 'j1', status })} />, { account });

  it('shows the score, its reason and who was invited', async () => {
    sourcing.recommended.mockResolvedValue(ranked);
    const view = render();
    expect(await screen.findByText('Très bon profil')).toBeInTheDocument();
    expect(screen.getByText('Invitation envoyée')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Inviter Bilel Test à postuler' })).toBeInTheDocument();
    view.unmount();
    render('CLOSED');
    await screen.findByText('Correct');
    expect(screen.queryByRole('button', { name: /Inviter/ })).not.toBeInTheDocument();
  });

  it('handles an empty answer and a failure', async () => {
    sourcing.recommended.mockResolvedValueOnce([]).mockRejectedValue(new HttpError(503, 'Indisponible'));
    const view = render();
    expect(await screen.findByText('Aucun candidat à recommander')).toBeInTheDocument();
    view.unmount();
    render();
    expect(await screen.findByRole('button', { name: /Réessayer/ })).toBeInTheDocument();
  });
});
