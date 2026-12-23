import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeAccount, makeJob } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import { ApprovalsPage } from './ApprovalsPage';

const APPROVAL = '/jobs/job-1/approval';
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const decisions = () => calls.filter((c) => c.method === 'post' && c.url === APPROVAL).map(sentBody);
const show = () => renderAt(<ApprovalsPage />, { route: '/recruiter/approvals', account: makeAccount('RECRUITER') });
const pending = async (name = 'Développeur backend') => within(await screen.findByRole('region', { name }));

beforeEach(() => {
  routes = {
    'get /jobs/pending-approval': { data: [makeJob({ status: 'DRAFT', pendingApproval: true }), makeJob({ id: 'job-2', title: 'Comptable', publishAt: '2099-01-10T09:00:00Z' })] },
  };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
});

describe('offers waiting for an owner (FE-JOB-18)', () => {
  it('approves an offer, published right away, and leaves the others', async () => {
    routes[`post ${APPROVAL}`] = { data: makeJob({ status: 'PUBLISHED' }) };
    show();
    const offer = await pending();
    expect(offer.getByRole('link', { name: 'Modifier' })).toHaveAttribute('href', '/recruiter/jobs/job-1/edit');
    expect((await pending('Comptable')).getByText(/Publication prévue le/)).toBeInTheDocument();
    fireEvent.click(offer.getByRole('button', { name: 'Valider' }));
    expect(await screen.findByText('Offre publiée.')).toBeInTheDocument();
    expect(decisions()).toEqual([{ approved: true }]);
    expect(screen.queryByRole('region', { name: 'Développeur backend' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Comptable' })).toBeInTheDocument();
  });

  it('says when an approved offer waits for its publication date', async () => {
    routes[`post ${APPROVAL}`] = { data: makeJob({ status: 'DRAFT' }) };
    show();
    fireEvent.click((await pending()).getByRole('button', { name: 'Valider' }));
    expect(await screen.findByText('Offre validée : elle sera publiée à la date prévue.')).toBeInTheDocument();
  });

  it('requires a reason to send an offer back', async () => {
    routes[`post ${APPROVAL}`] = { data: makeJob({ status: 'DRAFT' }) };
    show();
    const offer = await pending();
    fireEvent.click(offer.getByRole('button', { name: 'Demander des changements' }));
    fireEvent.click(offer.getByRole('button', { name: 'Annuler' }));
    fireEvent.click(offer.getByRole('button', { name: 'Demander des changements' }));
    fireEvent.click(offer.getByRole('button', { name: 'Renvoyer l’offre' }));
    expect(offer.getByRole('alert')).toHaveTextContent('Expliquez ce qui est à revoir.');
    expect(decisions()).toEqual([]);
    fireEvent.change(offer.getByLabelText('Ce qui est à revoir'), { target: { value: ' Précisez le salaire. ' } });
    fireEvent.click(offer.getByRole('button', { name: 'Renvoyer l’offre' }));
    expect(await screen.findByText('Offre renvoyée à son auteur.')).toBeInTheDocument();
    expect(decisions()).toEqual([{ approved: false, reason: 'Précisez le salaire.' }]);
  });

  it('points to the subscription when the free plan is full (402)', async () => {
    routes[`post ${APPROVAL}`] = { status: 402, data: { message: 'Trois offres au plus.' } };
    show();
    const offer = await pending();
    fireEvent.click(offer.getByRole('button', { name: 'Valider' }));
    expect(await offer.findByRole('alert')).toHaveTextContent('Trois offres au plus.');
    expect(offer.getByRole('link', { name: 'Voir l’abonnement' })).toHaveAttribute('href', '/recruiter/subscription');
    expect(offer.getByRole('button', { name: 'Valider' })).toBeEnabled();
  });

  it('retries a failed load, then says when nothing waits', async () => {
    routes['get /jobs/pending-approval'] = { status: 503 };
    show();
    await screen.findByText('Service indisponible');
    routes['get /jobs/pending-approval'] = { data: [] };
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Aucune offre en attente')).toBeInTheDocument();
  });
});
