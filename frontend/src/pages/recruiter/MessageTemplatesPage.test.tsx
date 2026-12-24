import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAccount } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import { MessageTemplatesPage } from './MessageTemplatesPage';

const URL = '/applications/message-templates';
const refusal = { id: 't1', name: 'Refus', content: 'Bonjour {prenom}, merci.', updatedAt: '2026-10-01T09:00:00Z' };
const long = { id: 't2', name: 'Suivi', content: 'x'.repeat(120), updatedAt: '2026-10-01T09:00:00Z' };
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = () => renderAt(<MessageTemplatesPage />, { route: '/recruiter/templates', account: makeAccount('RECRUITER') });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  routes = { [`get ${URL}`]: { data: [refusal, long] } };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('message templates (FE-COMP-04)', () => {
  it('refuses an incomplete template, previews the variables and lists the new one by name', async () => {
    routes[`post ${URL}`] = { data: { ...refusal, id: 't3', name: 'Convocation' } };
    show();
    expect(await screen.findByText(`${'x'.repeat(90)}…`)).toBeInTheDocument();
    type('Nom', 'Convocation');
    click('Enregistrer');
    expect(screen.getByRole('alert')).toHaveTextContent('Donnez un nom et un texte au modèle.');
    expect(sent('post', URL)).toHaveLength(0);

    type('Texte', 'Bonjour {prenom}, pour {offre}.');
    expect(screen.getByText('Bonjour Amine, pour Développeur Java.')).toBeInTheDocument();
    click('Enregistrer');
    expect(await screen.findByText('Modèle enregistré.')).toBeInTheDocument();
    expect(sentBody(sent('post', URL)[0])).toEqual({ name: 'Convocation', content: 'Bonjour {prenom}, pour {offre}.' });
    expect(screen.getAllByRole('listitem').map((li) => li.querySelector('.cell-strong')?.textContent)).toEqual(['Convocation', 'Refus', 'Suivi']);
    expect(screen.getByLabelText('Nom')).toHaveValue('');
  });

  it('edits a template in place, or gives up', async () => {
    routes[`put ${URL}/t1`] = { data: { ...refusal, name: 'Refus poli' } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier Refus' }));
    expect(screen.getByRole('heading', { name: 'Modifier le modèle' })).toBeInTheDocument();
    click('Annuler');
    expect(screen.getByRole('heading', { name: 'Nouveau modèle' })).toBeInTheDocument();
    click('Modifier Refus');
    type('Nom', 'Refus poli');
    click('Enregistrer');
    expect(await screen.findByText('Refus poli')).toBeInTheDocument();
    expect(sentBody(sent('put', `${URL}/t1`)[0])).toEqual({ name: 'Refus poli', content: refusal.content });
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('asks before deleting, and empties the form of the deleted template', async () => {
    routes[`delete ${URL}/t1`] = {};
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier Refus' }));
    click('Supprimer Refus');
    expect(sent('delete', `${URL}/t1`)).toHaveLength(0);
    click('Supprimer Refus');
    expect(await screen.findByRole('heading', { name: 'Nouveau modèle' })).toBeInTheDocument();
    expect(screen.queryByText('Refus')).not.toBeInTheDocument();
  });

  it('shows refused actions and keeps what was typed', async () => {
    routes[`post ${URL}`] = { status: 409, data: { message: 'Ce nom existe déjà.' } };
    routes[`delete ${URL}/t2`] = { status: 403 };
    show();
    await screen.findByText('Refus');
    type('Nom', 'Refus');
    type('Texte', 'Bonjour');
    click('Enregistrer');
    expect(await screen.findByText('Ce nom existe déjà.')).toBeInTheDocument();
    expect(screen.getByLabelText('Texte')).toHaveValue('Bonjour');
    click('Supprimer Suivi');
    expect(await screen.findByText('Vous n’avez pas accès à cette ressource.')).toBeInTheDocument();
    expect(screen.getByText('Suivi')).toBeInTheDocument();
  });

  it('retries a failed load and says when there is no template', async () => {
    routes[`get ${URL}`] = { status: 503 };
    show();
    await screen.findByText('Service indisponible');
    routes[`get ${URL}`] = { data: [] };
    click('Réessayer');
    expect(await screen.findByText('Aucun modèle. Commencez par une convocation ou un refus.')).toBeInTheDocument();
  });
});
