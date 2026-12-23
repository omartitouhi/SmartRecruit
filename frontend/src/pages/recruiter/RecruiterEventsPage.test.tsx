import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isoToLocalInput } from '../../lib/interview';
import { makeAccount, makeCompany, makeJob, page } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { RecruitmentEvent } from '../../types';
import { RecruiterEventsPage } from './RecruiterEventsPage';

const makeEvent = (overrides: Partial<RecruitmentEvent> = {}): RecruitmentEvent => ({
  id: 'ev-1',
  companyId: 'company-1',
  companyName: 'Carthage Fret',
  title: 'Job dating logistique',
  description: 'Venez nous voir.',
  startsAt: '2099-03-10T09:00:00Z',
  location: 'Tunis',
  onlineUrl: null,
  online: false,
  capacity: 30,
  jobIds: [],
  cancelled: false,
  registered: 12,
  waiting: 0,
  myPlace: null,
  ...overrides,
});

type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = () => renderAt(<RecruiterEventsPage />, { route: '/recruiter/events', account: makeAccount('RECRUITER') });
const button = (name: string) => screen.getByRole('button', { name });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const card = async (title: string) => within((await screen.findByRole('heading', { name: new RegExp(title) })).closest('article')!);

beforeEach(() => {
  routes = {
    'get /users/companies/me': { data: makeCompany() },
    'get /events/company': { data: [makeEvent()] },
    'get /jobs': { data: page([makeJob(), makeJob({ id: 'job-draft', title: 'Brouillon', status: 'DRAFT' })]) },
  };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('company events (FE-EVT-01)', () => {
  it('lists places, waiting list and state, with actions only on events to come', async () => {
    routes['get /events/company'] = {
      data: [
        makeEvent({ waiting: 4, online: true }),
        makeEvent({ id: 'ev-past', title: 'Forum passé', startsAt: '2020-01-10T09:00:00Z' }),
        makeEvent({ id: 'ev-off', title: 'Forum annulé', cancelled: true }),
      ],
    };
    show();
    const coming = await card('Job dating');
    expect(coming.getByText('12 / 30 places · 4 en liste d’attente')).toBeInTheDocument();
    expect(coming.getByText(/Tunis · En ligne/)).toBeInTheDocument();
    expect(coming.getByRole('button', { name: 'Modifier' })).toBeInTheDocument();

    const past = await card('Forum passé');
    expect(past.getByText('Passé')).toBeInTheDocument();
    expect(past.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument();
    const cancelled = await card('Forum annulé');
    expect(cancelled.getByText('Annulé')).toBeInTheDocument();
    expect(cancelled.queryByRole('button', { name: 'Annuler l’événement' })).not.toBeInTheDocument();
  });

  it('asks for a company first, and says when there is no event', async () => {
    delete routes['get /users/companies/me'];
    const { unmount } = show();
    expect(await screen.findByText('Présentez d’abord votre entreprise')).toBeInTheDocument();
    expect(sent('get', '/events/company')).toHaveLength(0);
    unmount();

    routes['get /users/companies/me'] = { data: makeCompany() };
    routes['get /events/company'] = { data: [] };
    show();
    expect(await screen.findByText('Aucun événement')).toBeInTheDocument();
  });

  it('retries a failed load of the company, then of the events', async () => {
    routes['get /users/companies/me'] = { status: 503 };
    routes['get /events/company'] = { status: 503 };
    show();
    expect(await screen.findByText('Service indisponible')).toBeInTheDocument();
    routes['get /users/companies/me'] = { data: makeCompany() };
    fireEvent.click(button('Réessayer'));
    expect(await screen.findByRole('button', { name: 'Créer un événement' })).toBeInTheDocument();
    expect(await screen.findByText('Service indisponible')).toBeInTheDocument();
    routes['get /events/company'] = { data: [makeEvent()] };
    fireEvent.click(button('Réessayer'));
    expect(await screen.findByText('12 / 30 places')).toBeInTheDocument();
  });

  it('shows who registered and who waits, then hides the list', async () => {
    routes['get /events/ev-1/registrations'] = {
      data: [
        { candidateId: 'c1', candidateName: 'Amira Trabelsi', anonymous: false, registeredAt: '2026-10-01T09:00:00Z', place: 'REGISTERED' },
        { candidateId: 'c2', candidateName: null, anonymous: false, registeredAt: '2026-10-02T09:00:00Z', place: 'WAITING' },
        { candidateId: null, candidateName: null, anonymous: true, registeredAt: '2026-10-03T09:00:00Z', place: 'WAITING' },
      ],
    };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Voir les inscrits' }));
    const [first, second, third] = await screen.findAllByRole('listitem');
    expect(within(first).getByText('Amira Trabelsi')).toBeInTheDocument();
    expect(within(first).getByText('Inscrit·e')).toBeInTheDocument();
    expect(within(second).getByText('Compte supprimé')).toBeInTheDocument();
    expect(within(second).getByText('Liste d’attente')).toBeInTheDocument();
    expect(within(third).getByText('Candidat anonyme')).toBeInTheDocument();
    fireEvent.click(button('Masquer les inscrits'));
    expect(screen.queryByText('Amira Trabelsi')).not.toBeInTheDocument();
  });

  it('retries the registrations and says when nobody registered', async () => {
    routes['get /events/ev-1/registrations'] = { status: 503 };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Voir les inscrits' }));
    await screen.findByText('Service indisponible');
    routes['get /events/ev-1/registrations'] = { data: [] };
    fireEvent.click(button('Réessayer'));
    expect(await screen.findByText('Personne n’est encore inscrit.')).toBeInTheDocument();
  });
});

describe('creating and editing an event', () => {
  it('names each field to correct without calling the API', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Créer un événement' }));
    type('Places', '0');
    type('Date et heure', '2020-01-01T10:00');
    fireEvent.click(button('Enregistrer'));
    expect(screen.getByText('Donnez un titre à l’événement.')).toBeInTheDocument();
    expect(screen.getByText('Choisissez une date et une heure à venir.')).toBeInTheDocument();
    expect(screen.getByText('Indiquez un lieu ou un lien de visioconférence.')).toBeInTheDocument();
    expect(screen.getByText('Entre 1 et 5 000 places.')).toBeInTheDocument();
    type('Lien de visioconférence', 'http://visio.tn');
    fireEvent.click(button('Enregistrer'));
    expect(screen.getByText('Le lien doit commencer par https://')).toBeInTheDocument();
    expect(sent('post', '/events')).toHaveLength(0);
  });

  it('creates an online event with a published offer and puts the latest first', async () => {
    routes['post /events'] = { data: makeEvent({ id: 'ev-2', title: 'Portes ouvertes', startsAt: '2099-05-01T09:00:00Z' }) };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Créer un événement' }));
    type('Titre', ' Portes ouvertes ');
    type('Date et heure', '2099-05-01T10:00');
    type('Lien de visioconférence', 'https://visio.tn/abc');
    const offer = await screen.findByRole('checkbox', { name: 'Développeur backend' });
    expect(screen.queryByRole('checkbox', { name: 'Brouillon' })).not.toBeInTheDocument();
    fireEvent.click(offer);
    fireEvent.click(offer);
    fireEvent.click(offer);
    fireEvent.click(button('Enregistrer'));

    expect(await screen.findByText('Événement enregistré.')).toBeInTheDocument();
    expect(sentBody(sent('post', '/events')[0])).toEqual({
      title: 'Portes ouvertes',
      description: null,
      startsAt: new Date('2099-05-01T10:00').toISOString(),
      location: null,
      onlineUrl: 'https://visio.tn/abc',
      capacity: 30,
      jobIds: ['job-1'],
    });
    expect(screen.getAllByRole('article').map((a) => within(a).getByRole('heading').textContent?.trim())).toEqual(['Portes ouvertes', 'Job dating logistique']);
    expect(button('Créer un événement')).toBeInTheDocument();
  });

  it('pre-fills the saved event, keeps its offers and replaces it in the list', async () => {
    routes['get /events/company'] = { data: [makeEvent({ jobIds: ['job-draft'] })] };
    routes['put /events/ev-1'] = { data: makeEvent({ title: 'Job dating transport' }) };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }));
    expect(screen.getByLabelText('Date et heure')).toHaveValue(isoToLocalInput('2099-03-10T09:00:00Z'));
    expect(await screen.findByRole('checkbox', { name: 'Brouillon' })).toBeChecked();
    type('Titre', 'Job dating transport');
    type('Description', 'Trois métiers à découvrir.');
    type('Lieu', 'Sousse');
    fireEvent.click(button('Enregistrer'));
    expect(await screen.findByRole('heading', { name: 'Job dating transport' })).toBeInTheDocument();
    expect(sentBody(sent('put', '/events/ev-1')[0])).toMatchObject({ location: 'Sousse', description: 'Trois métiers à découvrir.', jobIds: ['job-draft'] });
    expect(screen.queryByText(/Job dating logistique/)).not.toBeInTheDocument();
  });

  it('keeps the form with the server errors, and closes it on cancel', async () => {
    routes['put /events/ev-1'] = { status: 400, data: { message: 'Requête invalide.', fieldErrors: { capacity: 'Moins que les inscrits.' } } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }));
    fireEvent.click(button('Enregistrer'));
    expect(await screen.findByText('Requête invalide.')).toBeInTheDocument();
    expect(screen.getByLabelText('Places')).toBeInvalid();
    expect(button('Enregistrer')).toBeEnabled();
    fireEvent.click(button('Annuler'));
    expect(screen.queryByLabelText('Titre')).not.toBeInTheDocument();
  });
});

describe('cancelling an event', () => {
  it('asks first, then marks the event as cancelled', async () => {
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    routes['post /events/ev-1/cancellation'] = { data: makeEvent({ cancelled: true }) };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Annuler l’événement' }));
    expect(sent('post', '/events/ev-1/cancellation')).toHaveLength(0);
    fireEvent.click(button('Annuler l’événement'));
    expect(await screen.findByText('Événement annulé.')).toBeInTheDocument();
    expect(screen.getByText('Annulé')).toBeInTheDocument();
  });

  it('shows why the cancellation failed', async () => {
    routes['post /events/ev-1/cancellation'] = { status: 409, data: { message: 'Cet événement a déjà eu lieu.' } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Annuler l’événement' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cet événement a déjà eu lieu.');
    await waitFor(() => expect(button('Annuler l’événement')).toBeEnabled());
  });
});
