import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { slotStarts } from '../../lib/mentoring';
import { makeAccount } from '../../test/fixtures';
import { mockHttp } from '../../test/http';
import { renderAt } from '../../test/render';
import { MentoringPage } from '../candidate/MentoringPage';
import { MentorPage } from './MentorPage';

const DAY = 24 * 60;
const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const times = (starts: number) => ({ startsAt: at(starts), durationMinutes: 30, closesAt: at(starts + 90) });
const base = { cancelled: false, feedback: null, rating: null, ratingComment: null };
const profile = { name: 'Sami Haddad', company: 'Fret', headline: 'Recruteur tech', bio: 'Bonjour', topics: ['CV'], active: true, rating: 4.5, sessions: 2 };
const session = (id: string, starts: number, over = {}) => ({ id, ...times(starts), ...base, kind: 'ADVICE', goal: `But ${id}`, candidateName: `Candidat ${id}`, ...over });
const booking = (id: string, starts: number, over = {}) => ({ id, ...times(starts), ...base, kind: 'ADVICE', goal: `But ${id}`, mentorName: 'Sami Haddad', company: 'Fret', ...over });
const mentor = (id: string, name: string, topics: string[], slots: unknown[]) => ({ id, name, companyId: 'co', company: 'Fret', headline: 'Métier', bio: 'Bio', topics, rating: null, sessions: 0, slots });

let routes: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).map((c) => (c.data ? JSON.parse(String(c.data)) : null));

beforeEach(() => {
  routes = { 'get /users/companies/me': { data: { id: 'co', name: 'Fret' } } };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('mentor side (FE-MENT-01)', () => {
  const show = () => renderAt(<MentorPage />, { route: '/recruiter/mentoring', account: makeAccount('RECRUITER') });

  it('turns a recruiter into a mentor', async () => {
    routes['get /mentoring/me'] = { status: 204 };
    routes['put /mentoring/me'] = { data: profile };
    routes['get /mentoring/me/sessions'] = { data: [] };
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Devenir mentor' }));
    expect(await screen.findByText('Écrivez votre métier et votre présentation.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Votre métier en une ligne'), 'Recruteur tech');
    await user.type(screen.getByLabelText('Ce que vous pouvez apporter'), 'Bonjour');
    await user.type(screen.getByLabelText(/^Sujets/), 'CV, CV,  Data ,');
    await user.click(screen.getByRole('button', { name: 'Devenir mentor' }));
    expect(await screen.findByText('Visible des candidats')).toBeInTheDocument();
    expect(sent('put', '/mentoring/me')).toEqual([{ headline: 'Recruteur tech', bio: 'Bonjour', topics: ['CV', 'Data'], active: true }]);
    expect(await screen.findByText(/Aucun créneau libre/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Modifier ma présentation' }));
    await user.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.getByText('Visible des candidats')).toBeInTheDocument();
  });

  it('opens the slots that fit, removes one', async () => {
    routes['get /mentoring/me'] = { data: profile };
    routes['get /mentoring/me/sessions'] = { data: [] };
    routes['post /mentoring/me/sessions'] = { status: 201, data: [session('n1', 3 * DAY, { kind: null, goal: null, candidateName: null })] };
    routes['delete /mentoring/me/sessions/n1'] = { status: 204 };
    const user = userEvent.setup();
    show();
    const to = await screen.findByLabelText('À');
    await user.clear(to);
    await user.type(to, '17:10');
    await user.click(screen.getByRole('button', { name: 'Ouvrir ces créneaux' }));
    expect(await screen.findByText('Aucun créneau ne tient entre ces deux heures.')).toBeInTheDocument();
    await user.clear(to);
    await user.type(to, '18:10');
    expect(screen.getByText('2 séances possibles')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ouvrir ces créneaux' }));
    await user.click(await screen.findByRole('button', { name: /Retirer le créneau/ }));
    expect(await screen.findByText(/Aucun créneau libre/)).toBeInTheDocument();
    expect(sent('post', '/mentoring/me/sessions')[0]).toMatchObject({ durationMinutes: 30, startsAt: [expect.any(String), expect.any(String)] });
  });

  it('follows the sessions: enter, call off, advise', async () => {
    routes['get /mentoring/me'] = { data: { ...profile, active: false, rating: null } };
    routes['get /mentoring/me/sessions'] = { data: [session('later', 2 * DAY), session('now', 5), session('past', -DAY, { rating: 4, ratingComment: 'Merci' })] };
    routes['delete /mentoring/me/sessions/later'] = { status: 204 };
    routes['put /mentoring/me/sessions/past/feedback'] = { data: session('past', -DAY, { feedback: 'Soignez vos exemples' }) };
    const user = userEvent.setup();
    show();
    const card = async (name: string) => within(await screen.findByRole('article', { name: new RegExp(name) }));
    expect((await card('Candidat now')).getByRole('link', { name: 'Entrer dans la salle' })).toHaveAttribute('href', '/mentoring/now');
    await user.click((await card('Candidat later')).getByRole('button', { name: 'Annuler la séance' }));
    expect(await (await card('Candidat later')).findByText('Annulée')).toBeInTheDocument();
    await user.click((await card('Candidat past')).getByRole('button', { name: 'Écrire mes conseils' }));
    await user.type(screen.getByLabelText('Vos conseils au candidat'), 'Soignez vos exemples');
    await user.click(screen.getByRole('button', { name: 'Envoyer les conseils' }));
    expect(await (await card('Candidat past')).findByText('Soignez vos exemples')).toBeInTheDocument();
    expect(screen.getByText('En pause')).toBeInTheDocument();
  });
});

describe('candidate side (FE-MENT-02)', () => {
  const show = () => renderAt(<MentoringPage />, { route: '/candidate/mentoring', account: makeAccount('CANDIDATE') });
  const slot = { id: 'free', startsAt: at(2 * DAY), durationMinutes: 30 };

  it('filters the mentors and books a mock interview', async () => {
    routes['get /mentoring/bookings'] = { data: [] };
    routes['get /mentoring/mentors'] = { data: [mentor('a', 'Sami', ['CV'], [slot]), mentor('b', 'Rim', ['Data'], [])] };
    routes['put /mentoring/sessions/free/booking'] = { data: booking('free', 2 * DAY, { kind: 'MOCK_INTERVIEW' }) };
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Data' }));
    expect(screen.queryByRole('heading', { name: 'Sami' })).not.toBeInTheDocument();
    expect(screen.getByText('Pas de créneau libre pour le moment.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Data' }));

    await user.click(screen.getByRole('button', { name: /^Choisir le/ }));
    await user.click(screen.getByRole('button', { name: 'Réserver la séance' }));
    expect(await screen.findByText('Dites au mentor ce que vous attendez de la séance.')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Entretien blanc/ }));
    await user.type(screen.getByLabelText(/^Ce que vous attendez/), 'But free');
    await user.click(screen.getByRole('button', { name: 'Réserver la séance' }));
    expect(await screen.findByRole('heading', { name: 'Mes séances' })).toBeInTheDocument();
    expect(sent('put', '/mentoring/sessions/free/booking')).toEqual([{ kind: 'MOCK_INTERVIEW', goal: 'But free' }]);
  });

  it('gives a session up, rates another and reads the advice', async () => {
    routes['get /mentoring/mentors'] = { data: [] };
    routes['get /mentoring/bookings'] = { data: [booking('next', 2 * DAY), booking('past', -DAY, { feedback: 'Bravo' }), booking('off', DAY, { cancelled: true })] };
    routes['delete /mentoring/sessions/next/booking'] = { status: 204 };
    routes['put /mentoring/sessions/past/rating'] = { data: booking('past', -DAY, { rating: 5 }) };
    const user = userEvent.setup();
    show();
    expect(await screen.findByText('Bravo')).toBeInTheDocument();
    expect(screen.getByText('Annulée par le mentor')).toBeInTheDocument();
    expect(await screen.findByText('Aucun mentor pour le moment')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Annuler la séance' }));
    await waitFor(() => expect(screen.queryByText('But next')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Noter la séance' }));
    expect(await screen.findByText('Choisissez une note.')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '5 sur 5' }));
    await user.click(screen.getByRole('button', { name: 'Noter la séance' }));
    expect(await screen.findByText('Votre note : 5 sur 5')).toBeInTheDocument();
    expect(sent('put', '/mentoring/sessions/past/rating')).toEqual([{ rating: 5, comment: null }]);
  });
});

it('cuts a range into slots', () => {
  expect(slotStarts('2027-01-04', '17:00', '18:30', 45)).toHaveLength(2);
  expect(slotStarts('2027-01-04', '17:00', '17:20', 30)).toEqual([]);
  expect(slotStarts('', '17:00', '18:00', 30)).toEqual([]);
});
