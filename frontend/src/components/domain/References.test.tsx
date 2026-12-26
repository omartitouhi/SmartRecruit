import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MyReferenceRequest } from '../../api/references';
import { ReferencePage } from '../../pages/public/ReferencePage';
import { makeAccount } from '../../test/fixtures';
import { mockHttp } from '../../test/http';
import { renderAt } from '../../test/render';
import { MyReferences } from './MyReferences';
import { ReferencesPanel } from './ReferencesPanel';

const TEAM = '/applications/a/references';
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const given = (id: string, over = {}) => ({ id, name: `Personne ${id}`, email: `${id}@demo.tn`, relation: 'MANAGER', workedAt: 'Sahel', status: 'WAITING', sentAt: daysAgo(3), ...over });

let routes: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).map((c) => (c.data ? JSON.parse(String(c.data)) : null));

beforeEach(() => {
  routes = {};
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('references, company side (FE-REF-01)', () => {
  const show = () => renderAt(<ReferencesPanel applicationId="a" />, { route: '/', account: makeAccount('RECRUITER') });

  it('asks for references', async () => {
    routes[`get ${TEAM}`] = { data: { wanted: null, requestedAt: null, references: [] } };
    routes[`put ${TEAM}/request`] = { data: { wanted: 3, requestedAt: daysAgo(0), references: [] } };
    const user = userEvent.setup();
    show();
    await user.selectOptions(await screen.findByLabelText('Nombre de références'), '3');
    await user.click(screen.getByRole('button', { name: 'Demander des références' }));
    expect(await screen.findByText('Le candidat n’a encore cité personne.')).toBeInTheDocument();
    expect(sent('put', `${TEAM}/request`)).toEqual([{ wanted: 3 }]);
  });

  it('shows the answers', async () => {
    const answer = { ratings: { SKILLS: 5 }, strengths: 'Très autonome', improvements: 'Déléguer', workAgain: 'MAYBE' };
    routes[`get ${TEAM}`] = {
      data: { wanted: 2, requestedAt: daysAgo(4), references: [given('x', { status: 'ANSWERED', answeredAt: daysAgo(1), answer }), given('y', { answeredAt: null, answer: null })] },
    };
    show();
    expect(await screen.findByText('Très autonome')).toBeInTheDocument();
    expect(screen.getByText('Peut-être')).toBeInTheDocument();
    expect(screen.getAllByText('Pas d’avis')).toHaveLength(3);
    expect(screen.getByText('Réponse attendue')).toBeInTheDocument();
    expect(screen.getByText(/réponses reçues : 1 sur 2/)).toBeInTheDocument();
  });
});

describe('references, candidate side (FE-REF-02)', () => {
  function Host({ references, open = true }: { references: unknown[]; open?: boolean }) {
    const [request, setRequest] = useState({ applicationId: 'a', companyName: 'Acme', wanted: 2, requestedAt: daysAgo(4), references } as MyReferenceRequest);
    return <MyReferences request={request} open={open} onChange={setRequest} />;
  }
  const show = (references: unknown[], open?: boolean) => renderAt(<Host references={references} open={open} />, { route: '/', account: makeAccount('CANDIDATE') });

  it('names someone, with an explicit agreement', async () => {
    routes[`post ${TEAM}`] = { status: 201, data: given('n', { sentAt: daysAgo(0) }) };
    const user = userEvent.setup();
    show([]);
    await user.click(screen.getByRole('button', { name: 'Citer une personne' }));
    await user.click(screen.getByRole('button', { name: 'Envoyer la demande' }));
    expect(await screen.findByText(/Indiquez le nom, un e-mail valide/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Nom et prénom'), 'Personne n');
    await user.type(screen.getByLabelText('Adresse e-mail'), 'n@demo.tn');
    await user.type(screen.getByLabelText('Entreprise où vous travailliez ensemble'), 'Sahel');
    await user.selectOptions(screen.getByLabelText('Cette personne était'), 'COLLEAGUE');
    await user.click(screen.getByRole('button', { name: 'Envoyer la demande' }));
    expect(await screen.findByText(/Cochez la case/)).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Envoyer la demande' }));
    expect(await screen.findByText('Personne n')).toBeInTheDocument();
    expect(sent('post', TEAM)).toEqual([{ name: 'Personne n', email: 'n@demo.tn', relation: 'COLLEAGUE', workedAt: 'Sahel', consent: true }]);
    // Written to a moment ago: too early to insist.
    expect(screen.queryByRole('button', { name: 'Relancer' })).not.toBeInTheDocument();
  });

  it('reminds, removes, and only reads once the application is closed', async () => {
    routes[`post ${TEAM}/x/reminder`] = { data: given('x', { sentAt: daysAgo(0) }) };
    routes[`delete ${TEAM}/x`] = { status: 204 };
    const user = userEvent.setup();
    const { unmount } = show([given('x', { status: 'EXPIRED' })]);
    await user.click(screen.getByRole('button', { name: 'Relancer' }));
    expect(await screen.findByText('Réponse attendue')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retirer Personne x' }));
    await waitFor(() => expect(screen.queryByText('Personne x')).not.toBeInTheDocument());
    unmount();
    show([given('x')], false);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('references, the person named (FE-REF-03)', () => {
  const FORM = '/applications/references';
  const show = (route = '/reference?token=t') => renderAt(<ReferencePage />, { route });
  const form = { refereeName: 'Hela', candidateName: 'Amira Ben Salah', companyName: 'Acme', jobTitle: 'Dev Java', relation: 'MANAGER', workedAt: 'Sahel', expiresAt: daysAgo(-10) };

  it('answers without an account', async () => {
    routes[`post ${FORM}/form`] = { data: form };
    routes[`post ${FORM}/answer`] = { status: 204 };
    const user = userEvent.setup();
    show();
    expect(await screen.findByRole('heading', { name: 'Votre avis sur Amira Ben Salah' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Envoyer ma réponse' }));
    expect(await screen.findByText('Dites si vous retravailleriez avec cette personne.')).toBeInTheDocument();
    await user.click(screen.getAllByRole('radio', { name: '4 sur 5' })[0]);
    await user.type(screen.getByLabelText('Ses points forts'), 'Autonome');
    await user.click(screen.getByRole('radio', { name: 'Oui, sans hésiter' }));
    await user.click(screen.getByRole('button', { name: 'Envoyer ma réponse' }));
    expect(await screen.findByText('Merci pour votre réponse')).toBeInTheDocument();
    expect(sent('post', `${FORM}/answer`)).toEqual([{ token: 't', ratings: { SKILLS: 4 }, strengths: 'Autonome', improvements: null, workAgain: 'YES' }]);
  });

  it('may refuse, and learns that a link is over', async () => {
    routes[`post ${FORM}/form`] = { data: { ...form, jobTitle: null, companyName: null } };
    routes[`post ${FORM}/refusal`] = { status: 204 };
    const user = userEvent.setup();
    const first = show();
    await user.click(await screen.findByRole('button', { name: 'Je préfère ne pas répondre' }));
    expect(await screen.findByText('C’est noté')).toBeInTheDocument();
    first.unmount();
    delete routes[`post ${FORM}/form`];
    const second = show();
    expect(await screen.findByText('Ce lien n’est plus valable')).toBeInTheDocument();
    second.unmount();
    show('/reference');
    expect(await screen.findByText('Ce lien n’est plus valable')).toBeInTheDocument();
  });
});
