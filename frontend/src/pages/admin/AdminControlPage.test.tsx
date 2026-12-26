import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnnouncementBar } from '../../components/layout/AnnouncementBar';
import { forgetFeatureFlags } from '../../lib/featureFlags';
import { makeAccount } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import { AdminControlPage } from './AdminControlPage';

const BASE = '/dashboard/admin/control';
const KEYS = ['ai-recommendation', 'ai-skill-gap', 'ai-career-path', 'ai-practice', 'ai-assistant', 'ai-tracker', 'ai-copilot', 'ai-offer-writing', 'cv-import', 'campaigns', 'mentoring', 'events'];
const figures = (calls: number, cost: number) => ({ calls, failures: 1, prompt_tokens: 900, completion_tokens: 100, cost });
const announcement = (over = {}) => ({ id: 'a1', message: 'Maintenance dimanche', tone: 'WARNING', audience: 'ALL', startsAt: '2026-01-01T10:00:00Z', endsAt: null, ...over });

let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = () => renderAt(<AdminControlPage />, { route: '/admin/control', account: makeAccount('ADMIN') });

beforeEach(() => {
  forgetFeatureFlags();
  localStorage.clear();
  replies = {
    [`get ${BASE}/features`]: { data: KEYS.map((key) => ({ key, enabled: key === 'events' ? false : null, updatedAt: key === 'events' ? '2026-01-01T10:00:00Z' : null })) },
    'get /flags': { data: { flags: { 'cv-import': false } } },
    [`get ${BASE}/announcements`]: { data: [] },
    'get /ai/usage': { data: { llm: true, model: 'some/model', total: figures(12, 0.4), days: [{ day: new Date().toISOString().slice(0, 10), ...figures(12, 0.4) }], features: [{ feature: 'CV', ...figures(12, 0.004) }] } },
  };
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`] ?? { status: 404 });
});
afterEach(() => vi.restoreAllMocks());

describe('features (FE-CTRL-01)', () => {
  it('shows the state the gateway applies, and switches after a confirmation', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    replies[`put ${BASE}/features/mentoring`] = { data: { key: 'mentoring', enabled: false, updatedAt: '2026-01-02T10:00:00Z' } };
    show();
    const mentoring = await screen.findByRole('switch', { name: 'Mentorat' });
    expect(mentoring).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Événements' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Import de CV' })).not.toBeChecked();

    fireEvent.click(mentoring);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Mentorat'));
    expect(sent('put', `${BASE}/features/mentoring`)).toHaveLength(0);
    fireEvent.click(mentoring);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Mentorat' })).not.toBeChecked());
    expect(sentBody(sent('put', `${BASE}/features/mentoring`)[0])).toEqual({ enabled: false });
  });

  it('says why a switch failed', async () => {
    replies[`put ${BASE}/features/events`] = { status: 502, data: { message: 'Service en panne' } };
    show();
    fireEvent.click(await screen.findByRole('switch', { name: 'Événements' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Événements' })).not.toBeChecked();
  });
});

describe('announcements (FE-CTRL-02)', () => {
  it('checks, publishes and deletes', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    replies[`post ${BASE}/announcements`] = { status: 201, data: announcement() };
    replies[`delete ${BASE}/announcements/a1`] = { status: 204 };
    const user = userEvent.setup();
    show();
    const section = within(await screen.findByRole('region', { name: 'Annonces' }));
    const publish = section.getByRole('button', { name: 'Publier l’annonce' });
    await user.click(publish);
    expect(section.getByText('Écrivez le message.')).toBeInTheDocument();
    await user.type(section.getByLabelText('Message'), 'Maintenance dimanche');
    fireEvent.change(section.getByLabelText('Fin'), { target: { value: '2020-01-01T10:00' } });
    await user.click(publish);
    expect(section.getByText('La fin doit venir après le début.')).toBeInTheDocument();
    fireEvent.change(section.getByLabelText('Fin'), { target: { value: '' } });
    await user.selectOptions(section.getByLabelText('Public'), 'CANDIDATE');
    replies[`get ${BASE}/announcements`] = { data: [announcement(), announcement({ id: 'a2', message: 'Finie', endsAt: '2026-01-02T10:00:00Z' }), announcement({ id: 'a3', message: 'Bientôt', startsAt: '2999-01-01T10:00:00Z' })] };
    await user.click(publish);
    expect(await section.findByText('En ligne')).toBeInTheDocument();
    expect(section.getByText('Terminée')).toBeInTheDocument();
    expect(section.getByText('À venir')).toBeInTheDocument();
    expect(sentBody(sent('post', `${BASE}/announcements`)[0])).toEqual({ message: 'Maintenance dimanche', tone: 'INFO', audience: 'CANDIDATE', startsAt: null, endsAt: null });
    await user.click(section.getByRole('button', { name: 'Supprimer l’annonce « Maintenance dimanche »' }));
    await waitFor(() => expect(sent('delete', `${BASE}/announcements/a1`)).toHaveLength(1));
  });

  it('is read once by each person, and never blocks the page', async () => {
    replies['get /dashboard/announcements'] = { data: [announcement()] };
    const user = userEvent.setup();
    const first = renderAt(<AnnouncementBar />, { route: '/' });
    expect(await screen.findByText('Maintenance dimanche')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByText('Maintenance dimanche')).not.toBeInTheDocument();
    first.unmount();
    const { container } = renderAt(<AnnouncementBar />, { route: '/' });
    await waitFor(() => expect(sent('get', '/dashboard/announcements')).toHaveLength(2));
    expect(container.querySelector('.announcements')).toBeNull();
  });
});

describe('usage of the AI (FE-CTRL-03)', () => {
  it('shows the cost, the calls and what they were for', async () => {
    const user = userEvent.setup();
    show();
    const section = within(await screen.findByRole('region', { name: 'Consommation de l’IA' }));
    expect(await section.findByText('Lecture des CV')).toBeInTheDocument();
    expect(section.getByText(/12 appels · < 0,01/)).toBeInTheDocument();
    expect(section.getByText('some/model')).toBeInTheDocument();
    replies['get /ai/usage'] = { data: { llm: false, model: 'some/model', total: { ...figures(0, 0), failures: 0 }, days: [], features: [] } };
    await user.selectOptions(section.getByLabelText('Période'), '7');
    expect(await section.findByText('Aucun appel')).toBeInTheDocument();
    expect(section.getByText(/L’IA payante est éteinte/)).toBeInTheDocument();
  });
});
