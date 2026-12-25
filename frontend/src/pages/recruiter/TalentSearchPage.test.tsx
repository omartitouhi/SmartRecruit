import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { candidatesApi } from '../../api/candidates';
import { badgesApi } from '../../api/jobExtras';
import { HttpError } from '../../lib/errors';
import { makeAccount, makeProfile } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import type { CandidateSearchResult } from '../../types';
import { TalentSearchPage } from './TalentSearchPage';

vi.mock('../../api/candidates', async (original) => ({
  ...(await original<typeof import('../../api/candidates')>()),
  candidatesApi: { search: vi.fn(), getCandidate: vi.fn(), downloadCv: vi.fn(), getPhoto: vi.fn() },
}));

vi.mock('../../api/jobExtras', async (original) => ({
  ...(await original<typeof import('../../api/jobExtras')>()),
  badgesApi: { list: vi.fn() },
}));

const api = vi.mocked(candidatesApi);
const row: CandidateSearchResult = {
  id: 'c1',
  firstName: 'Amira',
  lastName: 'Trabelsi',
  headline: 'Dev backend',
  location: null,
  photoUrl: null,
  skills: [{ name: 'Java', level: 'EXPERT', years: 6 }],
  targetTitles: [],
  availability: 'OPEN',
};
const pageOf = (content: CandidateSearchResult[], totalPages = 1) => ({ content, page: 0, size: 20, totalElements: content.length, totalPages });
const show = (query = '') => renderAt(<TalentSearchPage />, { route: `/recruiter/talents${query}`, account: makeAccount('RECRUITER') });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(badgesApi.list).mockResolvedValue([]);
});

describe('talent search (FE-COMP-03)', () => {
  it('filters by skills, level and city', async () => {
    const user = userEvent.setup();
    api.search.mockResolvedValue(pageOf([row]));
    show();
    expect(await screen.findByText('Java · Expert · 6 ans')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Profil recherché'), 'une personne qui a géré la paie');
    await user.type(screen.getByLabelText('Compétences'), 'Java{Enter}Docker');
    await user.selectOptions(screen.getByLabelText('Niveau minimum'), 'ADVANCED');
    await user.type(screen.getByLabelText('Ville'), 'Tunis');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    expect(api.search).toHaveBeenLastCalledWith({
      q: 'une personne qui a géré la paie', skills: ['Java', 'Docker'], minLevel: 'ADVANCED', location: 'Tunis', page: 0, size: 20,
    });
  });

  it('reads a profile only once the recruiter opens it', async () => {
    const user = userEvent.setup();
    api.search.mockResolvedValue(pageOf([row]));
    api.getCandidate.mockResolvedValue(makeProfile({ id: 'c1' }));
    vi.mocked(badgesApi.list).mockResolvedValue([{ id: 'b1', skill: 'Java', score: 90, awardedAt: '2026-11-02T10:00:00Z', expired: false } as never]);
    show();
    const open = await screen.findByRole('button', { name: 'Voir le profil de Amira Trabelsi' });
    expect(api.getCandidate).not.toHaveBeenCalled();
    await user.click(open);
    const detail = within(screen.getByRole('complementary', { name: 'Détail du candidat' }));
    expect(await detail.findByText('amira@demo.tn')).toBeInTheDocument();
    expect(detail.getByText('Java · à confirmer')).toBeInTheDocument();
    expect(await detail.findByTitle('Test réussi le 2 novembre 2026')).toHaveTextContent('Java · 90 %');
    expect(badgesApi.list).toHaveBeenCalledWith('c1');
    expect(api.getCandidate).toHaveBeenCalledTimes(1);
  });

  it('offers to clear filters that match nobody', async () => {
    const user = userEvent.setup();
    api.search.mockResolvedValueOnce(pageOf([])).mockResolvedValue(pageOf([row]));
    show('?skills=Cobol&page=1');
    await user.click(await screen.findByRole('button', { name: 'Effacer les filtres' }));
    expect(await screen.findByText('Amira Trabelsi')).toBeInTheDocument();
    expect(api.search).toHaveBeenLastCalledWith({ q: '', skills: [], minLevel: '', location: '', page: 0, size: 20 });
  });

  it('says why a profile matches a free description (AI-SEARCH-01)', async () => {
    api.search.mockResolvedValue(pageOf([{ ...row, match: { score: 82, reason: 'Compétences : Java · Expérience : Ingénieure' } }]));
    show('?q=back-end');
    expect(await screen.findByText('Compétences : Java · Expérience : Ingénieure')).toBeInTheDocument();
    expect(screen.getByLabelText('Profil recherché')).toHaveValue('back-end');
  });

  it('turns the pages and reports an error', async () => {
    const user = userEvent.setup();
    api.search.mockResolvedValueOnce(pageOf([row], 2)).mockRejectedValue(new HttpError(503));
    show('?skills=Java');
    await user.click(await screen.findByRole('button', { name: 'Suivant' }));
    expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ skills: ['Java'], page: 1 }));
    expect(await screen.findByRole('button', { name: /Réessayer/ })).toBeInTheDocument();
  });
});
