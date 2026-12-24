import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { companiesApi } from '../../api/companies';
import { jobsApi } from '../../api/jobs';
import { messagesApi } from '../../api/messages';
import { pipelinesApi } from '../../api/pipelines';
import { recruitersApi } from '../../api/recruiters';
import { HttpError } from '../../lib/errors';
import { standardPipeline } from '../../lib/pipeline';
import { makeAccount, makeCompany, makeJob, makeRecruiterProfile } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import type { Pipeline } from '../../types';
import { PipelinePage } from './PipelinePage';

const custom: Pipeline = {
  companyId: 'company-1',
  jobId: 'job-1',
  source: 'JOB',
  stages: [
    { id: 's1', name: 'Tri', phase: 'IN_REVIEW', criteria: [], interviewers: [] },
    { id: 's2', name: 'Technique', phase: 'INTERVIEW', criteria: ['Architecture'], interviewers: [] },
  ],
  rules: [],
};

const showJob = () =>
  renderAt(<PipelinePage />, { route: '/recruiter/jobs/job-1/pipeline', path: '/recruiter/jobs/:jobId/pipeline', account: makeAccount('RECRUITER') });

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(companiesApi, 'getMine').mockResolvedValue(makeCompany({ members: ['recruiter-id', 'colleague'], owners: ['colleague'] }));
  vi.spyOn(jobsApi, 'get').mockResolvedValue(makeJob({ recruitmentSteps: [{ name: 'Échange RH', duration: null, stage: 'INTERVIEW' }] }));
  vi.spyOn(recruitersApi, 'get').mockResolvedValue(makeRecruiterProfile({ firstName: 'Sami', lastName: 'Ayari' }));
  vi.spyOn(messagesApi, 'templates').mockResolvedValue([]);
  vi.spyOn(pipelinesApi, 'forJob').mockResolvedValue(custom);
  vi.spyOn(pipelinesApi, 'saveForJob').mockImplementation(async () => custom);
});

describe('hiring stages of an offer (BE-PIPE-01)', () => {
  it('adds a round with its people and a rule, then saves the whole pipeline', async () => {
    const user = userEvent.setup();
    showJob();
    const interviews = within(await screen.findByRole('region', { name: 'Entretiens' }));
    await user.click(interviews.getByRole('button', { name: 'Ajouter un entretien' }));
    expect(interviews.getByLabelText('Nom de l’étape 2')).toHaveFocus();
    await user.keyboard('Direction');
    await user.click(interviews.getAllByRole('checkbox', { name: 'Sami Ayari' })[1]);
    await user.click(interviews.getByRole('button', { name: 'Monter Direction' }));
    await user.selectOptions(screen.getByLabelText('Quand le test technique est réussi'), 'Passer à « Technique »');
    await user.type(screen.getByLabelText('Message au candidat (facultatif)'), 'Bravo');
    await user.click(screen.getByRole('button', { name: 'Enregistrer les étapes' }));
    expect(pipelinesApi.saveForJob).toHaveBeenCalledWith('job-1', {
      stages: [
        { id: 's1', name: 'Tri', phase: 'IN_REVIEW', criteria: [], interviewers: [] },
        { name: 'Direction', phase: 'INTERVIEW', criteria: [], interviewers: ['colleague'] },
        { id: 's2', name: 'Technique', phase: 'INTERVIEW', criteria: ['Architecture'], interviewers: [] },
      ],
      rules: [{ trigger: 'TEST_PASSED', targetStage: 2, message: 'Bravo' }],
    });
    expect(await screen.findByText('Étapes enregistrées.')).toBeInTheDocument();
  });

  it('asks for a name before saving, and shows why the server refuses', async () => {
    const user = userEvent.setup();
    vi.mocked(pipelinesApi.saveForJob).mockRejectedValue(new HttpError(409, 'Des candidats sont à l’étape « Tri »'));
    showJob();
    const field = within(await screen.findByRole('region', { name: 'Examen des candidatures' })).getByLabelText('Nom de l’étape 1');
    await user.clear(field);
    await user.click(screen.getByRole('button', { name: 'Enregistrer les étapes' }));
    expect(screen.getByText('Donnez un nom à cette étape.')).toBeInTheDocument();
    expect(pipelinesApi.saveForJob).not.toHaveBeenCalled();
    await user.type(field, 'Présélection');
    await user.click(screen.getByRole('button', { name: 'Enregistrer les étapes' }));
    expect(await screen.findByText('Des candidats sont à l’étape « Tri »')).toBeInTheDocument();
  });

  it('takes over the steps announced in the offer', async () => {
    const user = userEvent.setup();
    showJob();
    await user.click(await screen.findByRole('button', { name: 'Reprendre les étapes annoncées dans l’offre' }));
    expect(screen.getByDisplayValue('Échange RH')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Technique')).not.toBeInTheDocument();
  });

  it('is read-only by default for a member who does not own the company', async () => {
    vi.spyOn(pipelinesApi, 'companyDefault').mockResolvedValue(standardPipeline('company-1'));
    renderAt(<PipelinePage />, { route: '/recruiter/pipeline', account: makeAccount('RECRUITER') });
    expect(await screen.findByText(/Seul un propriétaire/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer les étapes' })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByDisplayValue('En revue')).toBeDisabled());
  });
});
