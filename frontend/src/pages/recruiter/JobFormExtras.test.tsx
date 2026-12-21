import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jobsApi } from '../../api/jobs';
import { HttpError } from '../../lib/errors';
import { makeAccount, makeJob } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import type { Job } from '../../types';
import { EditJobPage } from './EditJobPage';

vi.mock('../../api/jobs', async (original) => ({
  ...(await original<typeof import('../../api/jobs')>()),
  jobsApi: { get: vi.fn(), create: vi.fn(), update: vi.fn() },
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

beforeEach(() => void vi.resetAllMocks());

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
