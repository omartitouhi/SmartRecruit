import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeAccount } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { RecruiterSettings } from '../../types';
import { RecruiterSettingsForm } from './RecruiterSettingsForm';

const URL = '/users/recruiters/me/settings';
const settings: RecruiterSettings = { signature: null, availability: [], mutedInApp: ['JOB_EXPIRING'], mutedEmail: [], language: 'fr', timeZone: 'Africa/Tunis' };
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = () => renderAt(<RecruiterSettingsForm />, { account: makeAccount('RECRUITER') });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  routes = { [`get ${URL}`]: { data: settings } };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
});

describe('recruiter settings (FE-COMP-09, FE-COMP-10)', () => {
  it('saves the signature, the availability, the language and the notifications', async () => {
    const saved: RecruiterSettings = { ...settings, signature: 'Sami, Carthage Fret' };
    routes[`put ${URL}`] = { data: saved };
    show();
    await screen.findByLabelText('Signature');
    type('Signature', 'Sami, Carthage Fret ');
    click('Ajouter une plage');
    type('Jour', '7');
    type('De', '14:00');
    type('À', '17:00');
    click('Ajouter une plage'); // the day after the last one, at the same hours: Sunday is followed by Monday
    type('Fuseau horaire', 'Europe/Paris');
    type('Langue des emails', 'en');
    const expiring = screen.getByRole('checkbox', { name: 'Offre bientôt clôturée, dans l’application' });
    expect(expiring).not.toBeChecked();
    fireEvent.click(expiring);
    expect(screen.getByRole('checkbox', { name: 'Message d’un candidat, dans l’application' })).toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'Message d’un candidat, par email' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Nouvelle candidature, par email' }));
    click('Enregistrer mes réglages');
    expect(await screen.findByText('Réglages enregistrés.')).toBeInTheDocument();
    expect(sentBody(sent('put', URL)[0])).toEqual({
      signature: 'Sami, Carthage Fret ',
      availability: [{ day: 7, start: '14:00', end: '17:00' }, { day: 1, start: '14:00', end: '17:00' }],
      mutedInApp: [],
      mutedEmail: ['APPLICATION_RECEIVED'],
      language: 'en',
      timeZone: 'Europe/Paris',
    });
    expect(screen.getByLabelText('Signature')).toHaveValue('Sami, Carthage Fret');
  });

  it('refuses a slot ending before it starts, until it is removed', async () => {
    routes[`put ${URL}`] = { status: 503, data: { message: 'Réglages indisponibles.' } };
    show();
    await screen.findByLabelText('Signature');
    click('Ajouter une plage');
    expect(screen.getByLabelText('Jour')).toHaveDisplayValue('Lundi');
    type('À', '08:00');
    click('Enregistrer mes réglages');
    expect(screen.getByRole('alert')).toHaveTextContent('Chaque plage doit finir après son début.');
    expect(sent('put', URL)).toHaveLength(0);
    click('Retirer la plage 1');
    click('Enregistrer mes réglages');
    expect(await screen.findByText('Réglages indisponibles.')).toBeInTheDocument();
  });

  it('keeps an unlisted time zone and stops at 21 slots', async () => {
    const availability = Array.from({ length: 20 }, () => ({ day: 1, start: '09:00', end: '10:00' }));
    routes[`get ${URL}`] = { data: { ...settings, timeZone: 'America/New_York', availability } };
    show();
    const zone = await screen.findByLabelText('Fuseau horaire');
    expect(zone).toHaveDisplayValue('America/New York');
    expect(within(zone).getAllByRole('option')).toHaveLength(6);
    click('Ajouter une plage');
    expect(screen.queryByRole('button', { name: 'Ajouter une plage' })).not.toBeInTheDocument();
  });

  it('retries a failed load', async () => {
    routes[`get ${URL}`] = { status: 503 };
    show();
    await screen.findByText('Service indisponible');
    routes[`get ${URL}`] = { data: settings };
    click('Réessayer');
    expect(await screen.findByLabelText('Signature')).toHaveValue('');
  });
});
