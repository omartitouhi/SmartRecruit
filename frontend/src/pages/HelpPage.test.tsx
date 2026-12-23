import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeAccount } from '../test/fixtures';
import { mockHttp, sentBody } from '../test/http';
import { renderAt } from '../test/render';
import type { SupportRequest } from '../types';
import { HelpPage } from './HelpPage';

const request = (overrides: Partial<SupportRequest> = {}): SupportRequest => ({
  id: 'r1', authorId: 'candidate-id', authorRole: 'CANDIDATE', subject: 'CV illisible', message: 'Mon CV ne passe pas.', status: 'OPEN',
  reply: null, createdAt: '2026-10-01T09:00:00Z', repliedAt: null, ...overrides,
});
const article = { id: 'a1', question: 'Comment postuler ?', answer: 'Ouvrez une offre.', updatedAt: '2026-10-01T09:00:00Z' };

let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const show = () => renderAt(<HelpPage />, { route: '/help', account: makeAccount('CANDIDATE') });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const posts = () => calls.filter((c) => c.method === 'post');

beforeEach(() => {
  replies = {
    'get /support/faq': { data: [article] },
    'get /support/requests/me': { data: [] },
  };
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`]);
});

describe('help page (FE-SUP-01)', () => {
  it('searches the FAQ with the words typed and says when nothing matches', async () => {
    show();
    expect(await screen.findByText('Comment postuler ?')).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/support/faq')?.params).toEqual({});
    expect(screen.queryByRole('heading', { name: 'Mes demandes' })).not.toBeInTheDocument();

    replies['get /support/faq'] = { data: [] };
    type('Votre question', '  salaire ');
    click('Chercher');
    expect(await screen.findByText('Aucun article trouvé')).toBeInTheDocument();
    expect(calls.at(-1)?.params).toEqual({ q: 'salaire' });
  });

  it('offers a retry when the FAQ cannot be loaded', async () => {
    replies['get /support/faq'] = { status: 503 };
    show();
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    replies['get /support/faq'] = { data: [article] };
    fireEvent.click(retry);
    expect(await screen.findByText('Ouvrez une offre.')).toBeInTheDocument();
  });

  it('sends a request to the support and lists it first', async () => {
    replies['get /support/requests/me'] = { data: [request({ id: 'r0', subject: 'Ancienne', status: 'RESOLVED', reply: 'C’est réglé.' })] };
    replies['post /support/requests'] = { data: request() };
    show();
    expect(await screen.findByText('C’est réglé.')).toBeInTheDocument();
    expect(screen.getByText('Résolue')).toBeInTheDocument();

    click('Contacter le support');
    type('Sujet', ' CV illisible ');
    click('Envoyer');
    expect(await screen.findByText('Indiquez un sujet et un message.')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);

    type('Message', 'Mon CV ne passe pas. ');
    click('Envoyer');
    expect(await screen.findByText('Demande envoyée au support.')).toBeInTheDocument();
    expect(sentBody(posts()[0])).toEqual({ subject: 'CV illisible', message: 'Mon CV ne passe pas.' });
    expect(screen.getAllByRole('article').map((a) => a.querySelector('h3')?.textContent)).toEqual(['CV illisible Ouverte', 'Ancienne Résolue']);
    expect(screen.queryByLabelText('Sujet')).not.toBeInTheDocument();
  });

  it('keeps the text when sending fails, and forgets text and error on Annuler', async () => {
    replies['post /support/requests'] = { status: 429 };
    show();
    await screen.findByText('Comment postuler ?');
    click('Contacter le support');
    type('Sujet', 'A');
    type('Message', 'B');
    click('Envoyer');
    expect(await screen.findByRole('alert')).toHaveTextContent('Trop de tentatives');
    expect(screen.getByLabelText('Message')).toHaveValue('B');

    click('Annuler');
    click('Contacter le support');
    expect(screen.getByLabelText('Message')).toHaveValue('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
