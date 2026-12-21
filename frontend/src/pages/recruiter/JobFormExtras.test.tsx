import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { companiesApi } from '../../api/companies';
import { jobsApi } from '../../api/jobs';
import { HttpError } from '../../lib/errors';
import { makeAccount, makeCompany, makeJob } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import type { Job } from '../../types';
import { EditJobPage } from './EditJobPage';
import { NewJobPage } from './NewJobPage';

vi.mock('../../api/jobs', async (original) => ({
  ...(await original<typeof import('../../api/jobs')>()),
  jobsApi: { get: vi.fn(), create: vi.fn(), update: vi.fn(), uploadCover: vi.fn(), removeCover: vi.fn(), getCover: vi.fn() },
}));

vi.mock('../../api/companies', async (original) => ({
  ...(await original<typeof import('../../api/companies')>()),
  companiesApi: { getMine: vi.fn() },
}));

const jobs = vi.mocked(jobsApi);

/** The edit page on a saved offer: a save sends only what changed. */
async function edit(job: Partial<Job> = {}) {
  jobs.get.mockResolvedValue(makeJob(job));
  jobs.update.mockImplementation(async (_id, patch) => makeJob({ ...job, ...patch } as Partial<Job>));
  renderAt(<EditJobPage />, { route: '/recruiter/jobs/job-1/edit', path: '/recruiter/jobs/:jobId/edit', account: makeAccount('RECRUITER') });
  await screen.findByLabelText('Intitulé du poste');
  return userEvent.setup();
}
const save = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Enregistrer' }));
const sentPatch = async () => {
  await waitFor(() => expect(jobs.update).toHaveBeenCalled());
  return jobs.update.mock.calls.at(-1)?.[1];
};
const section = (title: string) => screen.getByText(title).closest('details') as HTMLDetailsElement;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(companiesApi.getMine).mockResolvedValue(makeCompany());
});

describe('languages and education (FE-JOB-20)', () => {
  it('adds languages with their minimum level and the minimum education', async () => {
    const user = await edit();
    expect(section('Langues et formation').open).toBe(false);
    await user.selectOptions(screen.getByLabelText('Niveau minimum de la nouvelle langue'), 'C1');
    await user.type(screen.getByLabelText('Nouvelle langue demandée'), 'Anglais{Enter}');
    await user.type(screen.getByLabelText('Nouvelle langue demandée'), 'anglais{Enter}');
    await user.type(screen.getByLabelText('Nouvelle langue demandée'), 'Français');
    await user.click(screen.getByRole('button', { name: 'Ajouter la langue' }));
    await user.selectOptions(screen.getByLabelText('Niveau minimum en Français'), 'NATIVE');
    await user.selectOptions(screen.getByLabelText('Formation minimum'), 'BAC_5');
    await save(user);
    expect(await sentPatch()).toEqual({
      requiredLanguages: [
        { language: 'Anglais', minLevel: 'C1' },
        { language: 'Français', minLevel: 'NATIVE' },
      ],
      minEducation: 'BAC_5',
    });
  });

  it('opens the section of a filled offer and removes its values', async () => {
    const user = await edit({ requiredLanguages: [{ language: 'Anglais', minLevel: 'B2' }], minEducation: 'BAC_3' });
    expect(section('Langues et formation').open).toBe(true);
    expect(screen.getByText('1 langue · Bac+3 (licence)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retirer Anglais' }));
    await user.selectOptions(screen.getByLabelText('Formation minimum'), '');
    await save(user);
    expect(await sentPatch()).toEqual({ requiredLanguages: [], minEducation: null });
  });

  it('opens a folded section to show the server error of one of its items', async () => {
    const user = await edit();
    jobs.update.mockRejectedValue(new HttpError(400, 'Requête invalide', { 'requiredLanguages[0].minLevel': 'Niveau inconnu' }));
    await user.type(screen.getByLabelText('Lieu'), ' Nord');
    await save(user);
    expect(await screen.findByText('Niveau inconnu')).toBeInTheDocument();
    expect(section('Langues et formation').open).toBe(true);
    expect(screen.getByLabelText('Nouvelle langue demandée')).toHaveFocus();
  });
});

describe('practical information (FE-JOB-21)', () => {
  it('asks for a duration only when the contract has one', async () => {
    const user = await edit();
    expect(screen.queryByLabelText('Durée (mois)')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Contrat'), 'STAGE');
    await user.type(screen.getByLabelText('Durée (mois)'), '61');
    await user.type(screen.getByLabelText('Date de début'), '2027-02-01');
    await save(user);
    expect(screen.getByText('Entre 1 et 60 mois.')).toBeInTheDocument();
    expect(jobs.update).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText('Durée (mois)'));
    await user.type(screen.getByLabelText('Durée (mois)'), '6');
    await save(user);
    expect(await sentPatch()).toEqual({ contractType: 'STAGE', durationMonths: 6, startDate: '2027-02-01' });
  });

  it('drops the duration when the contract no longer has one', async () => {
    const user = await edit({ contractType: 'CDD', durationMonths: 12 });
    await user.selectOptions(screen.getByLabelText('Contrat'), 'CDI');
    await save(user);
    expect(await sentPatch()).toEqual({ contractType: 'CDI', durationMonths: null });
  });
});

describe('recruitment steps (FE-JOB-22)', () => {
  const names = () => screen.getAllByLabelText(/^Nom de l’étape/).map((i) => (i as HTMLInputElement).value);
  const STEPS = [
    { name: 'CV', duration: null, stage: 'IN_REVIEW' as const },
    { name: 'Entretien', duration: '1 h', stage: 'INTERVIEW' as const },
    { name: 'Offre', duration: null, stage: 'ACCEPTED' as const },
  ];

  it('adds steps, up to 6, and refuses an unnamed one', async () => {
    const user = await edit();
    const add = screen.getByRole('button', { name: 'Ajouter une étape' });
    await user.click(add);
    expect(screen.getByLabelText('Nom de l’étape 1')).toHaveFocus();
    await user.type(screen.getByLabelText('Nom de l’étape 1'), 'CV');
    await user.type(screen.getByLabelText('Durée ou délai de l’étape 1'), '3 jours');
    await user.click(add);
    await save(user);
    expect(screen.getByText('Nommez cette étape ou retirez-la.')).toBeInTheDocument();
    expect(jobs.update).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Nom de l’étape 2'), 'Entretien');
    await user.selectOptions(screen.getByLabelText('Statut associé à l’étape 2'), 'INTERVIEW');
    await save(user);
    expect(await sentPatch()).toEqual({
      recruitmentSteps: [
        { name: 'CV', duration: '3 jours' },
        { name: 'Entretien', duration: null, stage: 'INTERVIEW' },
      ],
    });
    for (let i = 0; i < 4; i++) await user.click(add);
    expect(add).toBeDisabled();
  });

  it('reorders with the keyboard, keeps the focus and announces the move', async () => {
    const user = await edit({ recruitmentSteps: STEPS });
    screen.getByRole('button', { name: 'Monter Offre' }).focus();
    await user.keyboard('{Enter}');
    expect(names()).toEqual(['CV', 'Offre', 'Entretien']);
    expect(screen.getByRole('button', { name: 'Monter Offre' })).toHaveFocus();
    expect(screen.getByText('Offre : position 2 sur 3.')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(names()).toEqual(['Offre', 'CV', 'Entretien']);
    // First position: « Monter » is disabled, the focus goes to « Descendre ».
    expect(screen.getByRole('button', { name: 'Descendre Offre' })).toHaveFocus();
    await save(user);
    expect(await sentPatch()).toEqual({
      recruitmentSteps: [
        { name: 'Offre', duration: null },
        { name: 'CV', duration: null },
        { name: 'Entretien', duration: '1 h' },
      ],
    });
  });

  it('reorders by dragging the handle, and removes a step', async () => {
    const user = await edit({ recruitmentSteps: STEPS });
    const rows = document.querySelectorAll('.steps-editor__item');
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' };
    fireEvent.dragStart(rows[0].querySelector('.steps-editor__handle')!, { dataTransfer });
    fireEvent.dragOver(rows[2], { dataTransfer });
    fireEvent.dragEnd(rows[0].querySelector('.steps-editor__handle')!);
    expect(names()).toEqual(['Entretien', 'Offre', 'CV']);
    await user.click(screen.getByRole('button', { name: 'Retirer Offre' }));
    expect(names()).toEqual(['Entretien', 'CV']);
  });
});

describe('category and tags (FE-JOB-23)', () => {
  it('sends a category and up to 5 short tags', async () => {
    const user = await edit();
    await user.selectOptions(screen.getByLabelText('Catégorie'), 'DATA');
    const tags = screen.getByLabelText('Mots-clés');
    await user.type(tags, `${'x'.repeat(31)}{Enter}`);
    await save(user);
    expect(screen.getByText('30 caractères au maximum chacun.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `Retirer ${'x'.repeat(31)}` }));
    await user.type(tags, 'a,b,B,c,d,e,f,');
    await save(user);
    expect(await sentPatch()).toEqual({ category: 'DATA', tags: ['a', 'b', 'c', 'd', 'e'] });
  });
});

describe('benefits and cover (FE-JOB-24)', () => {
  const COVER = '/api/v1/jobs/job-1/cover?v=1';
  const file = (type = 'image/png', size = 4) => new File([new Uint8Array(size)], 'cover.png', { type });
  const pick = (picked: File) => fireEvent.change(screen.getByLabelText('Image de couverture'), { target: { files: [picked] } });

  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:cover');
    URL.revokeObjectURL = vi.fn();
    jobs.getCover.mockResolvedValue(new Blob(['x']));
  });

  it('sends the benefits of the offer', async () => {
    const user = await edit();
    await user.click(screen.getByRole('button', { name: 'Télétravail' }));
    await save(user);
    expect(await sentPatch()).toEqual({ benefits: ['Télétravail'] });
  });

  it('refuses a wrong type and a file over 2 MB before sending', async () => {
    await edit();
    pick(file('image/svg+xml'));
    expect(screen.getByText('Choisissez une image PNG, JPEG ou WebP.')).toBeInTheDocument();
    pick(file('image/png', 0));
    expect(screen.getByText('Ce fichier est vide.')).toBeInTheDocument();
    pick(file('image/png', 2 * 1024 * 1024 + 1));
    expect(screen.getByText('L’image ne doit pas dépasser 2 Mo.')).toBeInTheDocument();
    pick(file());
    expect(screen.getByText('« cover.png » sera envoyée à l’enregistrement.')).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('img.cover')?.getAttribute('src')).toMatch(/^data:image\/png/));
  });

  it('sends only the image when nothing else changed', async () => {
    const user = await edit();
    jobs.uploadCover.mockResolvedValue(makeJob({ coverUrl: COVER }));
    const image = file();
    pick(image);
    await save(user);
    expect(await screen.findByText('Les modifications sont enregistrées.')).toBeInTheDocument();
    expect(jobs.uploadCover).toHaveBeenCalledWith('job-1', image);
    expect(jobs.update).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Retirer l’image' })).toBeInTheDocument();
  });

  it('removes the image on save, unless the recruiter changes their mind', async () => {
    const user = await edit({ coverUrl: COVER });
    jobs.removeCover.mockResolvedValue();
    await user.click(await screen.findByRole('button', { name: 'Retirer l’image' }));
    await user.click(screen.getByRole('button', { name: 'Garder l’image' }));
    await user.click(screen.getByRole('button', { name: 'Retirer l’image' }));
    await save(user);
    await waitFor(() => expect(jobs.removeCover).toHaveBeenCalledWith('job-1'));
    await waitFor(() => expect(document.querySelector('img.cover')).toBeNull());
  });

  it('says what was saved when only the image failed, and sends just the image again', async () => {
    const user = await edit();
    jobs.uploadCover.mockRejectedValueOnce(new HttpError(413));
    await user.type(screen.getByLabelText('Lieu'), ' Nord');
    pick(file());
    await save(user);
    expect(await screen.findByText(/Les autres modifications sont enregistrées, mais l’image n’a pas été envoyée/)).toBeInTheDocument();
    jobs.uploadCover.mockResolvedValue(makeJob({ coverUrl: COVER }));
    await save(user);
    expect(await screen.findByText('Les modifications sont enregistrées.')).toBeInTheDocument();
    expect(jobs.update).toHaveBeenCalledTimes(1);
    expect(jobs.uploadCover).toHaveBeenCalledTimes(2);
  });

  it('keeps the new offer when its image cannot be sent', async () => {
    const user = userEvent.setup();
    vi.mocked(companiesApi.getMine).mockResolvedValue(makeCompany());
    jobs.create.mockResolvedValue(makeJob());
    jobs.get.mockResolvedValue(makeJob());
    jobs.uploadCover.mockRejectedValue(new HttpError(503));
    renderAt(
      <Routes>
        <Route path="new" element={<NewJobPage />} />
        <Route path=":jobId/edit" element={<EditJobPage />} />
      </Routes>,
      { route: '/recruiter/jobs/new', path: '/recruiter/jobs/*', account: makeAccount('RECRUITER') },
    );
    await user.type(await screen.findByLabelText('Intitulé du poste'), 'Développeur Go');
    await user.type(screen.getByLabelText('Lieu'), 'Tunis');
    await user.type(screen.getByLabelText('Missions'), 'Vous développez nos services Go avec une équipe de cinq personnes.');
    await user.type(screen.getByLabelText('Nouvelle compétence'), 'Go{Enter}');
    pick(file());
    await user.click(screen.getByRole('button', { name: 'Publier l’offre' }));
    expect(await screen.findByRole('heading', { name: 'Modifier l’offre' })).toBeInTheDocument();
    expect(screen.getByText(/L’offre est publiée, mais son image n’a pas été envoyée/)).toBeInTheDocument();
    expect(jobs.create).toHaveBeenCalledTimes(1);
  });
});
