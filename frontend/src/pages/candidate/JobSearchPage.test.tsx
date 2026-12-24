import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jobsApi } from '../../api/jobs';
import { HttpError } from '../../lib/errors';
import { makeAccount, makeJob, page } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import { JobSearchPage, SEARCH_DEBOUNCE_MS } from './JobSearchPage';

vi.mock('../../api/jobs', async (original) => ({
  ...(await original<typeof import('../../api/jobs')>()),
  jobsApi: { search: vi.fn(), facets: vi.fn(), get: vi.fn(), recommendations: vi.fn(), create: vi.fn(), update: vi.fn(), updateStatus: vi.fn() },
}));

const search = vi.mocked(jobsApi.search);
const facets = vi.mocked(jobsApi.facets);
const show = (route = '/candidate/jobs') =>
  renderAt(<JobSearchPage />, { route, path: '/candidate/jobs', account: makeAccount('CANDIDATE') });
const lastParams = () => search.mock.calls.at(-1)?.[0];

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  search.mockResolvedValue(page([makeJob(), makeJob({ id: 'job-2', title: 'Data engineer' })]));
  facets.mockRejectedValue(new HttpError(503)); // the counts are a bonus: the page works without them
});
afterEach(() => vi.useRealTimers());

const typer = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

describe('job search', () => {
  it('lists the published offers with a link to each detail page', async () => {
    show();
    expect(await screen.findByText('2 offres')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Développeur backend/ })).toHaveAttribute('href', '/candidate/jobs/job-1');
    expect(search).toHaveBeenCalledWith({
      keyword: '',
      location: '',
      skills: [],
      contractType: '',
      experienceLevel: '',
      workMode: '',
      minSalary: '',
      category: '',
      tag: '',
      language: '',
      benefit: '',
      page: 0,
      size: 20,
    });
  });

  it('refreshes the list once, after the last keystroke, not on every key', async () => {
    const user = typer();
    show();
    await screen.findByText('2 offres');
    search.mockClear();

    await user.type(screen.getByLabelText('Recherche'), 'java');
    expect(search).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS - 50));
    expect(search).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(100));

    expect(search).toHaveBeenCalledTimes(1);
    expect(lastParams()).toMatchObject({ keyword: 'java', page: 0 });
  });

  it('sends the comma-separated skills as a list and the selects as filters', async () => {
    const user = typer();
    show();
    await screen.findByText('2 offres');
    await user.type(screen.getByLabelText('Compétences'), 'Java, React ,');
    await user.selectOptions(screen.getByLabelText('Contrat'), 'CDI');
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS + 50));
    expect(lastParams()).toMatchObject({ skills: ['Java', 'React'], contractType: 'CDI' });
  });

  it('restores the filters from the URL', async () => {
    show('/candidate/jobs?keyword=react&location=Sfax&experienceLevel=SENIOR&page=1');
    await screen.findByText('2 offres');
    expect(screen.getByLabelText('Recherche')).toHaveValue('react');
    expect(screen.getByLabelText('Ville')).toHaveValue('Sfax');
    expect(lastParams()).toMatchObject({ keyword: 'react', location: 'Sfax', experienceLevel: 'SENIOR', page: 1 });
  });

  it('filters by category, tag, language and benefit, kept in the URL (FE-JOB-23)', async () => {
    const user = typer();
    show('/candidate/jobs?tag=cloud&benefit=Mutuelle');
    await screen.findByText('2 offres');
    expect(screen.getByText('Plus de filtres (2)').closest('details')).toHaveAttribute('open');
    expect(screen.getByLabelText('Mot-clé')).toHaveValue('cloud');
    expect(lastParams()).toMatchObject({ tag: 'cloud', benefit: 'Mutuelle' });
    await user.selectOptions(screen.getByLabelText('Catégorie'), 'IT');
    await user.type(screen.getByLabelText('Langue demandée'), 'Anglais');
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS + 50));
    expect(lastParams()).toMatchObject({ category: 'IT', tag: 'cloud', language: 'Anglais', benefit: 'Mutuelle' });
  });

  it('filters on a tag clicked on a card, keeping the other filters', async () => {
    const user = typer();
    search.mockResolvedValue(page([makeJob({ tags: ['temps réel', 'cloud'], category: 'DATA' })]));
    show('/candidate/jobs?keyword=java&page=1');
    await user.click(await screen.findByRole('link', { name: 'Offres avec le mot-clé temps réel' }));
    expect(lastParams()).toMatchObject({ keyword: 'java', tag: 'temps réel', page: 0 });
    expect(await screen.findByLabelText('Mot-clé')).toHaveValue('temps réel');
    expect(screen.getByText('Plus de filtres (1)').closest('details')).toHaveAttribute('open');
  });

  it('counts the offers by contract, level and city, and filters on a city (BE-OPS-15)', async () => {
    const user = typer();
    facets.mockResolvedValue({
      locations: [{ value: 'Tunis', count: 4 }, { value: 'Sfax', count: 1 }],
      contractTypes: [{ value: 'CDI', count: 5 }],
      experienceLevels: [{ value: 'SENIOR', count: 2 }],
    });
    show('/candidate/jobs?keyword=devlopeur&page=1');
    expect(await screen.findByRole('option', { name: 'CDI · 5' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'CDD · 0' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Senior · 2' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tunis 4' }));
    expect(lastParams()).toMatchObject({ keyword: 'devlopeur', location: 'Tunis', page: 0 });
    expect(facets.mock.calls.at(-1)?.[0]).toMatchObject({ keyword: 'devlopeur', location: 'Tunis' });
    const tunis = await screen.findByRole('button', { name: 'Tunis 4', pressed: true });
    await user.click(tunis);
    expect(lastParams()).toMatchObject({ location: '' });
  });

  it('pages through more than 20 results', async () => {
    const user = typer();
    search.mockResolvedValue(page([makeJob()], { totalElements: 45, totalPages: 3 }));
    show();
    expect(await screen.findByText('Page 1 sur 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Précédent' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Suivant' }));
    expect(lastParams()).toMatchObject({ page: 1 });
  });

  it('keeps showing the previous results while the next ones load', async () => {
    const user = typer();
    show();
    await screen.findByText('2 offres');
    search.mockReturnValue(new Promise(() => undefined));
    await user.type(screen.getByLabelText('Ville'), 'Sfax');
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS + 50));
    expect(screen.getByRole('link', { name: /Développeur backend/ })).toBeInTheDocument();
    expect(screen.getByText('2 offres').parentElement).toHaveAttribute('aria-busy', 'true');
  });

  it('offers to clear the filters when nothing matches', async () => {
    const user = typer();
    search.mockResolvedValueOnce(page([]));
    show('/candidate/jobs?keyword=zzz');
    expect(await screen.findByText('Aucune offre ne correspond')).toBeInTheDocument();
    search.mockResolvedValue(page([makeJob()]));
    await user.click(screen.getByRole('button', { name: 'Effacer les filtres' }));
    expect(await screen.findByText('1 offre')).toBeInTheDocument();
    expect(lastParams()).toMatchObject({ keyword: '' });
    expect(screen.getByLabelText('Recherche')).toHaveValue('');
  });

  it('shows an error with a retry', async () => {
    const user = typer();
    search.mockRejectedValueOnce(new HttpError(503));
    show();
    expect(await screen.findByText('Service indisponible')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('2 offres')).toBeInTheDocument();
  });
});
