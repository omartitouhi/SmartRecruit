import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAccount } from '../../test/fixtures';
import { mockHttp } from '../../test/http';
import { renderAt } from '../../test/render';
import { CareerPathPage } from './CareerPathPage';

const PATH = '/ai/career-path';
const skill = (name: string, over = {}) => ({ name, offers: 3, priority: 'HIGH', inCv: false, steps: ['Lire', 'Faire', 'Montrer'], done: [false, false, false], ...over });
const path = { title: 'Data engineer', offers: 4, readiness: 40, updatedAt: '2026-12-20T10:00:00Z', skills: [skill('Python', { inCv: true }), skill('Kafka'), skill('Airflow', { done: [true, true, true] })] };
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const show = () => renderAt(<CareerPathPage />, { route: '/candidate/career', account: makeAccount('CANDIDATE') });
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);

beforeEach(() => {
  routes = {
    [`get ${PATH}`]: { data: { path } },
    [`get ${PATH}/targets`]: { data: [{ title: 'Développeur Java', offers: 2, match: 75 }] },
    [`put ${PATH}`]: { data: path },
    [`put ${PATH}/steps`]: { data: { ...path, readiness: 55 } },
    [`delete ${PATH}`]: { status: 204 },
  };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
});
afterEach(() => vi.restoreAllMocks());

describe('career path (FE-CAREER-01)', () => {
  it('separates what is learned from what is left, and saves a step', async () => {
    const user = userEvent.setup();
    show();
    const missing = within(await screen.findByRole('region', { name: 'À apprendre' }));
    expect(missing.getByRole('heading', { name: 'Kafka' })).toBeInTheDocument();
    expect(missing.queryByRole('heading', { name: 'Airflow' })).not.toBeInTheDocument();
    const learned = within(screen.getByRole('region', { name: 'Compétences acquises' }));
    expect(learned.getByText('Dans votre CV')).toBeInTheDocument();
    expect(learned.getByText('Étapes terminées')).toBeInTheDocument();
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '40');
    await user.click(missing.getByRole('checkbox', { name: 'Faire' }));
    await waitFor(() => expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '55'));
    expect(JSON.parse(String(sent('put', `${PATH}/steps`)[0].data))).toEqual({ skill: 'Kafka', step: 1, done: true });
  });

  it('chooses a suggested job, or explains why a typed one has no path', async () => {
    const user = userEvent.setup();
    routes[`get ${PATH}`] = { data: { path: null } };
    routes[`put ${PATH}`] = { status: 404, data: { message: 'Aucune offre ne correspond' } };
    show();
    await user.click(await screen.findByRole('button', { name: 'Voir mon parcours' }));
    expect(screen.getByText('Saisissez le métier que vous visez.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Métier visé'), 'Astronaute');
    await user.click(screen.getByRole('button', { name: 'Voir mon parcours' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    routes[`put ${PATH}`] = { data: path };
    await user.click(await screen.findByRole('button', { name: 'Viser ce métier : Développeur Java' }));
    expect(await screen.findByRole('heading', { name: 'Data engineer' })).toBeInTheDocument();
    expect(JSON.parse(String(sent('put', PATH).at(-1)?.data))).toEqual({ title: 'Développeur Java' });
  });

  it('changes, refreshes and removes the path', async () => {
    const user = userEvent.setup();
    routes[`get ${PATH}/targets`] = { data: [] };
    show();
    await user.click(await screen.findByRole('button', { name: 'Changer de métier' }));
    expect(await screen.findByText('Pas encore de suggestion')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Garder mon métier actuel' }));
    await user.click(await screen.findByRole('button', { name: 'Actualiser' }));
    await waitFor(() => expect(sent('put', PATH)).toHaveLength(1));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await user.click(await screen.findByRole('button', { name: 'Supprimer' }));
    expect(confirm).toHaveBeenCalled();
    expect(await screen.findByLabelText('Métier visé')).toBeInTheDocument();
  });
});
