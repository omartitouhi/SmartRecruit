import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAccount, page } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { SupportRequest } from '../../types';
import { AdminSupportPage } from './AdminSupportPage';

const makeRequest = (overrides: Partial<SupportRequest> = {}): SupportRequest => ({
  id: 'r1', authorId: 'c1', authorRole: 'CANDIDATE', subject: 'CV illisible', message: 'Mon CV ne s’ouvre pas.', status: 'OPEN', reply: null,
  createdAt: '2026-10-01T09:00:00Z', repliedAt: null, ...overrides,
});
const article = { id: 'a1', question: 'Comment postuler ?', answer: 'Depuis une offre.', updatedAt: '2026-10-01T09:00:00Z' };
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = () => renderAt(<AdminSupportPage />, { route: '/admin/support', account: makeAccount('ADMIN') });
const faq = () => within(screen.getByRole('region', { name: 'FAQ' }));

beforeEach(() => {
  routes = { 'get /support/requests': { data: page([makeRequest()]) }, 'get /support/faq': { data: [article] } };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('support requests (FE-SUP-01)', () => {
  it('opens on the open requests, and goes back to the first page when the filter changes', async () => {
    routes['get /support/requests'] = { data: page([makeRequest()], { totalPages: 2 }) };
    show();
    expect(await screen.findByText('Mon CV ne s’ouvre pas.')).toBeInTheDocument();
    expect(screen.getByText(/Candidat/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Suivant' }));
    await screen.findByText('Page 2 sur 2');
    fireEvent.change(screen.getByLabelText('Demandes'), { target: { value: '' } });
    await waitFor(() => expect(sent('get', '/support/requests').at(-1)?.params).toEqual({ page: 0 }));
    expect(sent('get', '/support/requests').map((c) => c.params as unknown).slice(0, 2)).toEqual([{ status: 'OPEN', page: 0 }, { status: 'OPEN', page: 1 }]);
  });

  it('replies to a request, taken in charge by default, then reloads the list', async () => {
    routes['patch /support/requests/r1'] = { data: makeRequest({ status: 'RESOLVED' }) };
    show();
    const card = within((await screen.findByRole('heading', { name: /CV illisible/ })).closest('article')!);
    expect(card.getByLabelText('Statut')).toHaveValue('IN_PROGRESS');
    fireEvent.change(card.getByLabelText('Réponse'), { target: { value: 'C’est corrigé.' } });
    fireEvent.change(card.getByLabelText('Statut'), { target: { value: 'RESOLVED' } });
    routes['get /support/requests'] = { data: page([]) };
    fireEvent.click(card.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Demande mise à jour.')).toBeInTheDocument();
    expect(sentBody(sent('patch', '/support/requests/r1')[0])).toEqual({ status: 'RESOLVED', reply: 'C’est corrigé.' });
    expect(await screen.findByText('Aucune demande')).toBeInTheDocument();
  });

  it('shows the previous reply and keeps the text of a refused one', async () => {
    routes['get /support/requests'] = { data: page([makeRequest({ status: 'IN_PROGRESS', reply: 'Nous regardons.' })]) };
    routes['patch /support/requests/r1'] = { status: 503, data: { message: 'Support indisponible.' } };
    show();
    expect(await screen.findByText('Nous regardons.')).toBeInTheDocument();
    const card = within(screen.getByRole('article'));
    expect(card.getByText(/Remplace la réponse précédente/)).toBeInTheDocument();
    fireEvent.change(card.getByLabelText('Réponse'), { target: { value: 'Corrigé.' } });
    fireEvent.click(card.getByRole('button', { name: 'Enregistrer' }));
    expect(await card.findByText('Support indisponible.')).toBeInTheDocument();
    expect(card.getByLabelText('Réponse')).toHaveValue('Corrigé.');
  });

  it('retries a failed load', async () => {
    routes['get /support/requests'] = { status: 503 };
    show();
    await screen.findByText('Service indisponible');
    routes['get /support/requests'] = { data: page([]) };
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Aucune demande')).toBeInTheDocument();
  });
});

describe('FAQ articles', () => {
  it('requires both texts, then adds the article', async () => {
    routes['post /support/faq'] = { data: article };
    show();
    await screen.findByText('Comment postuler ?');
    fireEvent.click(faq().getByRole('button', { name: 'Ajouter l’article' }));
    expect(faq().getByRole('alert')).toHaveTextContent('La question et la réponse sont obligatoires.');
    expect(sent('post', '/support/faq')).toHaveLength(0);
    fireEvent.change(faq().getByLabelText('Question'), { target: { value: 'Et le CV ?' } });
    fireEvent.change(faq().getByLabelText('Réponse'), { target: { value: 'Au format PDF.' } });
    routes['get /support/faq'] = { data: [article, { ...article, id: 'a2', question: 'Et le CV ?' }] };
    fireEvent.click(faq().getByRole('button', { name: 'Ajouter l’article' }));
    expect(await screen.findByText('Article enregistré.')).toBeInTheDocument();
    expect(sentBody(sent('post', '/support/faq')[0])).toEqual({ question: 'Et le CV ?', answer: 'Au format PDF.' });
    expect(await faq().findByText('Et le CV ?')).toBeInTheDocument();
    expect(faq().getByLabelText('Question')).toHaveValue('');
  });

  it('edits an article, and shows a refusal', async () => {
    routes['put /support/faq/a1'] = { status: 409, data: { message: 'Question déjà présente.' } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier Comment postuler ?' }));
    fireEvent.click(faq().getByRole('button', { name: 'Annuler' }));
    expect(faq().getByLabelText('Question')).toHaveValue('');
    fireEvent.click(faq().getByRole('button', { name: 'Modifier Comment postuler ?' }));
    fireEvent.change(faq().getByLabelText('Réponse'), { target: { value: 'En un clic.' } });
    fireEvent.click(faq().getByRole('button', { name: 'Modifier l’article' }));
    expect(await faq().findByText('Question déjà présente.')).toBeInTheDocument();
    expect(sentBody(sent('put', '/support/faq/a1')[0])).toEqual({ question: 'Comment postuler ?', answer: 'En un clic.' });
    expect(faq().getByLabelText('Réponse')).toHaveValue('En un clic.');
  });

  it('keeps the text being written when another article is deleted', async () => {
    routes['get /support/faq'] = { data: [article, { ...article, id: 'a2', question: 'Et le CV ?' }] };
    routes['delete /support/faq/a1'] = {};
    routes['delete /support/faq/a2'] = {};
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier Et le CV ?' }));
    fireEvent.click(faq().getByRole('button', { name: 'Supprimer Comment postuler ?' }));
    expect(await screen.findByText('Article supprimé.')).toBeInTheDocument();
    expect(faq().getByLabelText('Question')).toHaveValue('Et le CV ?');
    await waitFor(() => expect(faq().getByRole('button', { name: 'Supprimer Et le CV ?' })).toBeEnabled());
    fireEvent.click(faq().getByRole('button', { name: 'Supprimer Et le CV ?' }));
    await waitFor(() => expect(faq().getByLabelText('Question')).toHaveValue(''));
  });

  it('deletes an article only once confirmed, and retries a failed list', async () => {
    routes['delete /support/faq/a1'] = {};
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    show();
    const remove = await screen.findByRole('button', { name: 'Supprimer Comment postuler ?' });
    fireEvent.click(remove);
    expect(sent('delete', '/support/faq/a1')).toHaveLength(0);
    routes['get /support/faq'] = { status: 503 };
    fireEvent.click(remove);
    expect(await screen.findByText('Article supprimé.')).toBeInTheDocument();
    await faq().findByText('Service indisponible');
    routes['get /support/faq'] = { data: [] };
    fireEvent.click(faq().getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(faq().queryByText('Comment postuler ?')).not.toBeInTheDocument());
  });
});
