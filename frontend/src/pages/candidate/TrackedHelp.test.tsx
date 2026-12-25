import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReceivedOffer, Tracked } from '../../api/tracker';
import { downloadBlob } from '../../lib/download';
import { makeAccount } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import { TrackedPage } from './TrackedPage';
import { TrackerComparePage } from './TrackerComparePage';

vi.mock('../../lib/download', () => ({ downloadBlob: vi.fn() }));

const ONE = '/applications/tracked/t1';
const account = makeAccount('CANDIDATE');
const OFFER: ReceivedOffer = { monthlySalary: 3000, yearlyBonus: null, remoteDays: 1, commuteMinutes: 60, leaveDays: null, startOn: null, answerBy: null, benefits: null };
const SONIA = { id: 'c1', name: 'Sonia', role: 'RH', email: 'sonia@example.com', phone: '+216 71 000 000' };

function tracked(more: Partial<Tracked> = {}): Tracked {
  return {
    id: 't1', title: 'Développeur Java', company: 'Médina Soft', location: 'Tunis', contractType: 'CDI', workMode: null, salary: null, source: null, url: null,
    description: null, skills: ['Java'], deadline: null, appliedOn: '2026-12-01', status: 'APPLIED', statusHistory: [], notes: [], events: [], coverLetter: null,
    adaptedCv: null, receivedOffer: null, contacts: [], documents: [], createdAt: '2026-12-01T09:00:00Z', updatedAt: '2026-12-01T09:00:00Z', ...more,
  };
}

let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const last = (key: string) => calls.findLast((c) => `${c.method} ${c.url}` === key)!;
const click = async (name: string | RegExp) => userEvent.click(await screen.findByRole('button', { name }));
const open = (more: Partial<Tracked> = {}) => {
  replies[`get ${ONE}`] = { data: tracked(more) };
  return renderAt(<TrackedPage />, { route: '/candidate/tracker/t1', path: '/candidate/tracker/:trackedId', account });
};

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(downloadBlob).mockClear();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  replies = {};
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`]);
});

describe('help on a tracked offer', () => {
  it('shows what looks doubtful, and stays quiet when the check fails (FE-TRACK-11)', async () => {
    replies['post /ai/external-jobs/t1/warnings'] = { data: [{ code: 'PAYMENT', title: 'On vous demande de l’argent', advice: 'N’envoyez rien.', quote: 'Frais de dossier : 30 DT' }] };
    const { unmount } = open({ description: 'Frais de dossier : 30 DT' });
    expect(await screen.findByText('À vérifier avant de répondre à cette offre')).toBeInTheDocument();
    expect(screen.getByText('Frais de dossier : 30 DT', { selector: 'q' })).toBeInTheDocument();
    unmount();
    replies['post /ai/external-jobs/t1/warnings'] = { status: 503 };
    open({ description: 'Texte' });
    await screen.findByRole('heading', { name: 'Développeur Java' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('adapts the CV, hides a skill, then saves and downloads it (FE-TRACK-10)', async () => {
    replies['post /ai/external-jobs/t1/cv'] = { data: { headline: 'Développeuse', about: 'Java.', skills: ['Java', 'Cuisine'], missingSkills: ['Kafka'] } };
    open();
    await click('Adapter mon CV');
    expect(await screen.findByLabelText('Titre du CV')).toHaveValue('Développeuse');
    expect(screen.getByText('Kafka')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Cuisine'));
    const cv = { template: 'classique', headline: 'Développeuse', about: 'Java.', skills: ['Java'] } as const;
    replies[`put ${ONE}/cv`] = { data: tracked({ adaptedCv: { ...cv, skills: [...cv.skills] } }) };
    await click('Enregistrer ce CV');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Enregistrer ce CV' })).not.toBeInTheDocument());
    expect(sentBody(last(`put ${ONE}/cv`))).toEqual(cv);
    replies['post /users/candidates/me/resume.pdf'] = { data: new Blob(['%PDF']) };
    await click('Télécharger le PDF');
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith('cv-medina-soft.pdf', expect.any(Blob)));
    expect(sentBody(last('post /users/candidates/me/resume.pdf'))).toEqual(cv);
    replies[`post ${ONE}/documents`] = { data: tracked({ documents: [{ id: 'd1', type: 'CV', name: 'cv-medina-soft.pdf', contentType: 'application/pdf', text: null, addedAt: '2026-12-02T09:00:00Z' }] }) };
    await click('Garder comme envoyé');
    expect(await screen.findByText('cv-medina-soft.pdf')).toBeInTheDocument();
  });

  it('drafts a message to open in the mail app (FE-TRACK-12)', async () => {
    replies['post /ai/external-jobs/t1/message'] = { data: { subject: 'Merci & à bientôt', body: 'Bonjour Sonia,\nMerci' } };
    open({ status: 'INTERVIEW', contacts: [SONIA] });
    await click('Rédiger le message');
    const link = await screen.findByRole('link', { name: 'Ouvrir dans ma messagerie' });
    expect(link).toHaveAttribute('href', 'mailto:sonia%40example.com?subject=Merci%20%26%20%C3%A0%20bient%C3%B4t&body=Bonjour%20Sonia%2C%0AMerci');
    expect(sentBody(last('post /ai/external-jobs/t1/message'))).toEqual({ kind: 'THANK_YOU', contactId: 'c1' });
    replies['post /ai/external-jobs/t1/message'] = { status: 503 };
    await click('Rédiger à nouveau');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Texte du message')).toHaveValue('Bonjour Sonia,\nMerci');
  });

  it('keeps the offer received and prepares the negotiation (FE-TRACK-13)', async () => {
    open({ status: 'OFFER' });
    await click('Noter l’offre reçue');
    const salary = screen.getByLabelText('Salaire net par mois (DT)');
    await userEvent.type(salary, '3000,5');
    await click('Enregistrer l’offre reçue');
    expect(screen.getByRole('alert')).toHaveTextContent('Un nombre entier');
    await userEvent.clear(salary);
    await userEvent.type(salary, '3000');
    await userEvent.type(screen.getByLabelText('Jours de télétravail par semaine'), '0');
    replies[`put ${ONE}/offer`] = { data: tracked({ status: 'OFFER', receivedOffer: OFFER }) };
    await click('Enregistrer l’offre reçue');
    expect(await screen.findByText(/^3.000 DT$/)).toBeInTheDocument();
    expect(sentBody(last(`put ${ONE}/offer`))).toEqual({ ...OFFER, remoteDays: 0, commuteMinutes: null });
    replies['post /ai/external-jobs/t1/negotiation'] = { data: { arguments: ['Atlas propose plus.'] } };
    await click('Préparer la négociation');
    expect(await screen.findByText('Atlas propose plus.')).toBeInTheDocument();
  });

  it('keeps contacts (FE-TRACK-14)', async () => {
    open();
    await click('Ajouter un contact');
    await userEvent.type(screen.getByLabelText('E-mail'), 'sonia');
    await click('Enregistrer le contact');
    expect(screen.getAllByRole('alert')).toHaveLength(2);
    await userEvent.type(screen.getByLabelText('Nom'), 'Sonia');
    await userEvent.type(screen.getByLabelText('E-mail'), '@example.com');
    replies[`post ${ONE}/contacts`] = { data: tracked({ contacts: [SONIA] }) };
    await click('Enregistrer le contact');
    expect(await screen.findByRole('link', { name: '+216 71 000 000' })).toHaveAttribute('href', 'tel:+21671000000');
    expect(sentBody(last(`post ${ONE}/contacts`))).toEqual({ name: 'Sonia', role: null, email: 'sonia@example.com', phone: null });
    await click('Modifier Sonia');
    expect(screen.getByLabelText('Rôle')).toHaveValue('RH');
    replies[`put ${ONE}/contacts/c1`] = { data: tracked({ contacts: [{ ...SONIA, name: 'Sonia B.' }] }) };
    await click('Enregistrer le contact');
    replies[`delete ${ONE}/contacts/c1`] = { data: tracked() };
    await click('Supprimer Sonia B.');
    await waitFor(() => expect(screen.queryByText('Sonia B.')).not.toBeInTheDocument());
  });

  it('keeps what was sent (FE-TRACK-14)', async () => {
    const letter = { id: 'd2', type: 'COVER_LETTER' as const, name: 'Lettre de motivation', contentType: 'text/plain', text: 'Madame', addedAt: '2026-12-02T09:00:00Z' };
    const cv = { id: 'd1', type: 'CV' as const, name: 'cv.pdf', contentType: 'application/pdf', text: null, addedAt: '2026-12-02T09:00:00Z' };
    open({ coverLetter: 'Madame' });
    const input = await screen.findByLabelText('Fichier à ajouter');
    await userEvent.upload(input, new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'gros.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText(/dépasse 5 Mo/)).toBeInTheDocument();
    replies[`post ${ONE}/documents`] = { data: tracked({ coverLetter: 'Madame', documents: [cv] }) };
    await userEvent.upload(input, new File(['%PDF'], 'cv.pdf', { type: 'application/pdf' }));
    replies[`get ${ONE}/documents/d1`] = { data: new Blob(['%PDF']) };
    await click('Télécharger cv.pdf');
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith('cv.pdf', expect.any(Blob)));
    replies[`post ${ONE}/documents/letter`] = { data: tracked({ coverLetter: 'Madame', documents: [cv, letter] }) };
    await click('Garder ma lettre actuelle');
    expect(await screen.findByText('Lire la lettre envoyée')).toBeInTheDocument();
    replies[`delete ${ONE}/documents/d1`] = { data: tracked({ documents: [letter] }) };
    await click('Supprimer cv.pdf');
    await waitFor(() => expect(screen.queryByText('cv.pdf')).not.toBeInTheDocument());
  });
});

describe('comparison of the offers received (FE-TRACK-13)', () => {
  const show = () => renderAt(<TrackerComparePage />, { route: '/candidate/tracker/compare', account });

  it('marks the better value of each line', async () => {
    replies['get /applications/tracked'] = { data: [
      tracked({ status: 'OFFER', receivedOffer: OFFER }),
      tracked({ id: 't2', company: 'Atlas', status: 'OFFER', receivedOffer: { ...OFFER, monthlySalary: 2900, yearlyBonus: 3000, remoteDays: 3 } }),
      tracked({ id: 't3', company: 'Perdue', status: 'REJECTED', receivedOffer: OFFER }),
    ] };
    show();
    const cells = async (name: string) => within(await screen.findByRole('row', { name: new RegExp(`^${name}`) })).getAllByRole('cell').map((c) => c.textContent!.replace(/\s/g, ' ').trim());
    expect(await cells('Salaire net par mois')).toEqual(['3 000 DT Mieux', '2 900 DT']);
    expect(await cells('Total net par an')).toEqual(['36 000 DT', '37 800 DT Mieux']);
    expect(await cells('Trajet par semaine')).toEqual(['8 h', '4 h Mieux']);
    expect(await cells('Congés par an')).toEqual(['Non précisé', 'Non précisé']);
    expect(screen.queryByText('Perdue')).not.toBeInTheDocument();
  });

  it('explains what to do without any offer, and offers a retry', async () => {
    replies['get /applications/tracked'] = { status: 503 };
    show();
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    replies['get /applications/tracked'] = { data: [tracked()] };
    await userEvent.click(retry);
    expect(await screen.findByText('Aucune offre à comparer')).toBeInTheDocument();
  });
});
