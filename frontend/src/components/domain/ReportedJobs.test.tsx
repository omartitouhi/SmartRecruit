import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeAccount } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { ReportedJob } from '../../types';
import { ReportedJobs } from './ReportedJobs';

const reported: ReportedJob = {
  jobId: 'job-1', title: 'Agent de saisie', companyId: 'company-1', status: 'PUBLISHED', count: 2,
  reports: [
    { reason: 'SCAM', comment: 'On me demande 200 dinars.', createdAt: '2026-10-01T09:00:00Z' },
    { reason: 'OTHER', comment: null, createdAt: '2026-10-02T09:00:00Z' },
  ],
};
const LIST = 'get /dashboard/admin/jobs/reports';
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = () => renderAt(<ReportedJobs />, { account: makeAccount('ADMIN') });
const card = async () => within(await screen.findByRole('region', { name: 'Agent de saisie' }));

beforeEach(() => {
  routes = { [LIST]: { data: [reported] } };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
});

describe('reported offers (FE-ADMIN-04)', () => {
  it('requires a reason, sent to the recruiter, to withdraw the offer', async () => {
    routes['patch /dashboard/admin/jobs/job-1/moderation'] = { data: {} };
    show();
    const job = await card();
    expect(job.getByText('2 signalements')).toBeInTheDocument();
    expect(job.getByText('Arnaque ou demande d’argent')).toBeInTheDocument();
    expect(job.getByText('On me demande 200 dinars.')).toBeInTheDocument();
    fireEvent.click(job.getByRole('button', { name: 'Retirer l’offre' }));
    expect(job.getByRole('alert')).toHaveTextContent('Indiquez le motif du retrait');
    expect(calls.filter((c) => c.method === 'patch')).toHaveLength(0);
    fireEvent.change(job.getByLabelText('Motif du retrait'), { target: { value: ' Arnaque ' } });
    fireEvent.click(job.getByRole('button', { name: 'Retirer l’offre' }));
    expect(await screen.findByText('Offre retirée.')).toBeInTheDocument();
    expect(sentBody(sent('patch', '/dashboard/admin/jobs/job-1/moderation')[0])).toEqual({ reason: 'Arnaque' });
    expect(screen.getByText('Aucun signalement en attente')).toBeInTheDocument();
  });

  it('dismisses the reports without a reason, or says why it failed', async () => {
    const url = '/dashboard/admin/jobs/job-1/reports/dismissal';
    routes[`post ${url}`] = { status: 503, data: { message: 'Modération indisponible.' } };
    show();
    const job = await card();
    fireEvent.click(job.getByRole('button', { name: 'Rejeter les signalements' }));
    expect(await job.findByText('Modération indisponible.')).toBeInTheDocument();
    routes[`post ${url}`] = {};
    fireEvent.click(job.getByRole('button', { name: 'Rejeter les signalements' }));
    expect(await screen.findByText('Signalements rejetés.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Agent de saisie' })).not.toBeInTheDocument();
  });

  it('retries a failed load', async () => {
    routes[LIST] = { status: 503 };
    show();
    await screen.findByText('Service indisponible');
    routes[LIST] = { data: [] };
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Aucun signalement en attente')).toBeInTheDocument();
  });
});
