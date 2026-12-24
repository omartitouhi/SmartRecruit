import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAccount, makeCompany, makeInvitation, makeRecruiterProfile } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import { TeamPage } from './TeamPage';

const COMPANY = '/users/companies/company-1';
const team = makeCompany({ members: ['recruiter-id', 'mate-id-long'], owners: ['recruiter-id'] });
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = () => renderAt(<TeamPage />, { route: '/recruiter/team', account: makeAccount('RECRUITER') });
const mate = makeRecruiterProfile({ id: 'mate-id-long', firstName: 'Ines', lastName: 'Gharbi', jobTitle: null });

beforeEach(() => {
  routes = {
    'get /users/companies/me': { data: team },
    [`get ${COMPANY}/invitations`]: { data: [] },
    'get /users/recruiters/recruiter-id': { data: makeRecruiterProfile() },
    'get /users/recruiters/mate-id-long': { data: mate },
  };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('managing the team (FE-COMP-04)', () => {
  it('names a member owner', async () => {
    routes[`patch ${COMPANY}/members/mate-id-long`] = { data: { ...team, owners: team.members } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Nommer Ines Gharbi propriétaire' }));
    expect(await screen.findByText('Ines Gharbi est propriétaire.')).toBeInTheDocument();
    expect(sentBody(sent('patch', `${COMPANY}/members/mate-id-long`)[0])).toEqual({ role: 'OWNER' });
    expect(screen.getAllByText('Propriétaire')).toHaveLength(2);
    expect(screen.getByText('Fonction non renseignée')).toBeInTheDocument();
  });

  it('warns an owner before they give up their own role, and shows the refusal for the last one', async () => {
    routes[`patch ${COMPANY}/members/recruiter-id`] = { status: 409, data: { message: 'Il faut au moins un propriétaire.' } };
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    show();
    const demote = await screen.findByRole('button', { name: 'Passer Sami Haddad en simple membre' });
    fireEvent.click(demote);
    expect(sent('patch', `${COMPANY}/members/recruiter-id`)).toHaveLength(0);
    fireEvent.click(demote);
    expect(await screen.findByText('Il faut au moins un propriétaire.')).toBeInTheDocument();
    expect(sentBody(sent('patch', `${COMPANY}/members/recruiter-id`)[0])).toEqual({ role: 'MEMBER' });
    expect(screen.queryByRole('button', { name: 'Retirer Sami Haddad de l’entreprise' })).not.toBeInTheDocument();
  });

  it('removes a member after confirmation and reads the company again', async () => {
    routes[`delete ${COMPANY}/members/mate-id-long`] = {};
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    show();
    const remove = await screen.findByRole('button', { name: 'Retirer Ines Gharbi de l’entreprise' });
    fireEvent.click(remove);
    expect(sent('delete', `${COMPANY}/members/mate-id-long`)).toHaveLength(0);
    routes['get /users/companies/me'] = { data: makeCompany({ owners: ['recruiter-id'] }) };
    fireEvent.click(remove);
    expect(await screen.findByText('Ines Gharbi ne fait plus partie de l’entreprise.')).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Membres' })).getAllByRole('listitem')).toHaveLength(1));
  });

  it('lets an owner require an approval of the offers of the members', async () => {
    routes[`patch ${COMPANY}`] = { data: { ...team, jobApprovalRequired: true } };
    show();
    const box = await screen.findByRole('checkbox', { name: /doivent être validées par un propriétaire/ });
    fireEvent.click(box);
    expect(await screen.findByText('Les offres des membres attendront votre validation.')).toBeInTheDocument();
    expect(sentBody(sent('patch', COMPANY)[0])).toEqual({ jobApprovalRequired: true });
    expect(box).toBeChecked();
    routes[`patch ${COMPANY}`] = { data: team };
    fireEvent.click(box);
    expect(await screen.findByText('Les membres publient sans validation.')).toBeInTheDocument();
  });

  it('gives a simple member no management action', async () => {
    routes['get /users/companies/me'] = { data: { ...team, owners: ['mate-id-long'] } };
    show();
    expect(await screen.findByText('Ines Gharbi')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nommer|Passer|Retirer/ })).not.toBeInTheDocument();
  });

  it('keeps a placeholder for a member without a profile', async () => {
    delete routes['get /users/recruiters/mate-id-long'];
    show();
    expect(await screen.findByText('Profil non renseigné')).toBeInTheDocument();
    expect(screen.getByText('mate-id-')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nommer Recruteur·se propriétaire' })).toBeInTheDocument();
  });
});

describe('loading the team', () => {
  it('retries the company, then the invitations', async () => {
    routes['get /users/companies/me'] = { status: 503 };
    routes[`get ${COMPANY}/invitations`] = { status: 503 };
    show();
    await screen.findByText('Service indisponible');
    routes['get /users/companies/me'] = { data: team };
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    const invite = within(await screen.findByRole('region', { name: 'Inviter un recruteur' }));
    await invite.findByText('Service indisponible');
    routes[`get ${COMPANY}/invitations`] = { data: [makeInvitation({ status: 'EXPIRED' })] };
    fireEvent.click(invite.getByRole('button', { name: 'Réessayer' }));
    expect(await invite.findByText('colleague@demo.tn')).toBeInTheDocument();
  });
});
