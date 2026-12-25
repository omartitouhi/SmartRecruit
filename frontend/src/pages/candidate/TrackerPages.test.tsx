import { createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tracked, TrackedSummary } from '../../api/tracker';
import { downloadBlob } from '../../lib/download';
import { makeAccount, makeApplication, makeJob } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import { PracticePage } from './PracticePage';
import { TrackedPage } from './TrackedPage';
import { TrackerExtensionPage } from './TrackerExtensionPage';
import { TrackerNewPage } from './TrackerNewPage';
import { TrackerPage } from './TrackerPage';

vi.mock('../../lib/download', () => ({ downloadBlob: vi.fn() }));

const soon = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const LIST = '/applications/tracked';
const ONE = `${LIST}/t1`;

function tracked(more: Partial<Tracked> = {}): Tracked {
  return {
    id: 't1', title: 'Développeur Java', company: 'Médina Soft', location: 'Tunis', contractType: 'CDI', workMode: null, salary: null, source: 'LinkedIn',
    url: 'https://www.linkedin.com/jobs/view/1', description: 'Des services Java.', skills: ['Java'], deadline: null, appliedOn: '2026-12-01', status: 'APPLIED',
    statusHistory: [{ status: 'APPLIED', changedAt: '2026-12-01T09:00:00Z' }], notes: [], events: [], coverLetter: null,
    adaptedCv: null, receivedOffer: null, contacts: [], documents: [],
    createdAt: '2026-12-01T09:00:00Z', updatedAt: '2026-12-01T09:00:00Z', ...more,
  };
}
const summary = (more: Partial<TrackedSummary> = {}) => ({ ...tracked(), notesCount: 0, ...more }) as TrackedSummary;

let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const call = (key: string) => calls.find((c) => `${c.method} ${c.url}` === key);
const account = makeAccount('CANDIDATE');

beforeEach(() => {
  vi.restoreAllMocks();
  replies = { 'get /applications/me': { data: [] } };
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`]);
});

describe('tracker (FE-TRACK-02, 03)', () => {
  const show = (query = '') => renderAt(<TrackerPage />, { route: `/candidate/tracker${query}`, account });
  const column = async (name: string) => within((await screen.findByRole('heading', { name: new RegExp(`^${name}`) })).closest('section')!);

  it('invites to add a first offer, and offers a retry on failure', async () => {
    replies[`get ${LIST}`] = { status: 503 };
    show();
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    replies[`get ${LIST}`] = { data: [] };
    fireEvent.click(retry);
    expect(await screen.findByText('Aucune offre suivie')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ajouter une offre' })).toHaveAttribute('href', '/candidate/tracker/new');
  });

  it('changes a status from the card, and puts it back when it fails', async () => {
    replies[`get ${LIST}`] = { data: [summary()] };
    replies[`patch ${ONE}/status`] = { data: tracked({ status: 'INTERVIEW' }) };
    show();
    await userEvent.selectOptions(await screen.findByLabelText('Statut de Développeur Java'), 'Entretien');
    expect((await column('Entretien')).getByRole('link', { name: 'Développeur Java' })).toBeInTheDocument();
    expect(sentBody(call(`patch ${ONE}/status`)!)).toEqual({ status: 'INTERVIEW' });
    replies[`patch ${ONE}/status`] = { status: 503 };
    await userEvent.selectOptions(screen.getByLabelText('Statut de Développeur Java'), 'Refusée');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect((await column('Entretien')).getByRole('link', { name: 'Développeur Java' })).toBeInTheDocument();
  });

  it('moves a dragged card, but asks how a finished application ended', async () => {
    replies[`get ${LIST}`] = { data: [summary()] };
    replies[`patch ${ONE}/status`] = { data: tracked({ status: 'OFFER' }) };
    show();
    const data: Record<string, string> = {};
    const dataTransfer = { setData: (k: string, v: string) => (data[k] = v), getData: (k: string) => data[k], get types() { return Object.keys(data); } };
    const target = async (name: string) => (await screen.findByRole('heading', { name: new RegExp(`^${name}`) })).closest('section')!;
    fireEvent.dragStart((await screen.findByRole('link', { name: 'Développeur Java' })).closest('li')!, { dataTransfer });
    const done = await target('Terminées');
    const over = createEvent.dragOver(done, { dataTransfer });
    fireEvent(done, over);
    expect(over.defaultPrevented).toBe(true);
    expect(done).toHaveAttribute('data-drop', 'over');
    fireEvent.drop(done, { dataTransfer });
    expect(screen.getByText(/Pour terminer une candidature/)).toBeInTheDocument();
    expect(call(`patch ${ONE}/status`)).toBeUndefined();
    fireEvent.drop(await target('Offre reçue'), { dataTransfer });
    await waitFor(() => expect(sentBody(call(`patch ${ONE}/status`)!)).toEqual({ status: 'OFFER' }));
    expect(screen.queryByText(/Pour terminer une candidature/)).not.toBeInTheDocument();
  });

  it('filters the list without minding accents', async () => {
    replies[`get ${LIST}`] = { data: [summary({ notesCount: 2 }), summary({ id: 't2', title: 'Testeur', status: 'REJECTED' })] };
    show('?view=list');
    await userEvent.type(await screen.findByLabelText('Rechercher'), 'developpeur');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('2 notes')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Statut'), 'Refusée');
    expect(screen.getByText('Aucune offre ne correspond')).toBeInTheDocument();
  });

  it('puts tracked dates and confirmed platform interviews in one calendar', async () => {
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    const event = { id: 'e1', type: 'FOLLOW_UP' as const, title: 'Relancer Sonia', startsAt: noon.toISOString(), durationMinutes: 15, location: null, remindBefore: null };
    replies[`get ${LIST}`] = { data: [summary({ events: [event] })] };
    const interview = { scheduledAt: noon.toISOString(), durationMinutes: 45, mode: 'PHONE' as const, location: null };
    replies['get /applications/me'] = { data: [makeApplication({ status: 'INTERVIEW', interview })] };
    replies['get /jobs/job-1'] = { data: makeJob() };
    show('?view=calendar');
    const calendar = within(await screen.findByRole('table'));
    expect(calendar.getByRole('link', { name: /Relancer Sonia/ })).toHaveAttribute('href', '/candidate/tracker/t1');
    expect(await calendar.findByRole('link', { name: /Entretien.*Développeur backend/ })).toHaveAttribute('href', '/candidate/applications?id=app-1');
    // Three months on, neighbouring days cannot show today.
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    expect(screen.getByText(/Rien de prévu ce mois-ci/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aujourd’hui' }));
    expect(screen.getByRole('link', { name: /Relancer Sonia/ })).toBeInTheDocument();
  });

  it('shows the results of the search', async () => {
    replies[`get ${LIST}`] = { data: [summary({ status: 'REJECTED', statusHistory: [{ status: 'APPLIED', changedAt: '2026-12-01T09:00:00Z' }, { status: 'REJECTED', changedAt: '2026-12-05T09:00:00Z' }] })] };
    show('?view=stats');
    expect(await screen.findByText('4 jours')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByRole('row', { name: /LinkedIn/ })).toHaveTextContent('100 %');
    replies[`get ${LIST}`] = { data: [summary({ status: 'TO_APPLY', appliedOn: null, statusHistory: [] })] };
    show('?view=stats');
    expect(await screen.findByText('Pas encore de statistiques')).toBeInTheDocument();
  });

  it('announces the next dates, not the past ones', async () => {
    const event = (id: string, title: string, startsAt: string) => ({ id, type: 'INTERVIEW' as const, title, startsAt, durationMinutes: 60, location: null, remindBefore: null });
    replies[`get ${LIST}`] = { data: [summary({ events: [event('a', 'Appel passé', soon(-2)), event('b', 'Entretien final', soon(30))] })] };
    show();
    const next = within(await screen.findByRole('region', { name: 'À venir' }));
    expect(next.getAllByRole('link')).toHaveLength(1);
    expect(next.getByText('Entretien final')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Liste' }));
    expect(screen.getByLabelText('Rechercher')).toBeInTheDocument();
  });
});

describe('add an offer (FE-TRACK-01)', () => {
  const show = () => renderAt(<TrackerNewPage />, { route: '/candidate/tracker/new', account });
  const read = () => userEvent.click(screen.getByRole('button', { name: 'Lire l’offre avec l’IA' }));

  it('asks for the text when the site hides the page, then saves what the AI found', async () => {
    replies['post /ai/external-jobs/read'] = { status: 422, data: { message: 'Copiez le texte de l’offre et collez-le ici.' } };
    replies[`post ${LIST}`] = { data: tracked({ id: 't9' }) };
    show();
    await read();
    expect(screen.getByRole('alert')).toHaveTextContent('Donnez le lien de l’offre');
    await userEvent.type(screen.getByLabelText('Lien de l’offre'), 'linkedin.com');
    await read();
    expect(screen.getByRole('alert')).toHaveTextContent('https://');
    await userEvent.clear(screen.getByLabelText('Lien de l’offre'));
    await userEvent.type(screen.getByLabelText('Lien de l’offre'), 'https://www.linkedin.com/jobs/view/1');
    await read();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Copiez le texte'));
    expect(screen.getByLabelText('Texte de l’offre')).toHaveFocus();

    const { id: _id, ...offer } = tracked({ appliedOn: null });
    replies['post /ai/external-jobs/read'] = { data: { ...offer, engine: 'rules' } };
    fireEvent.change(screen.getByLabelText('Texte de l’offre'), { target: { value: 'Développeur Java chez Médina Soft, à Tunis.' } });
    await read();
    expect(await screen.findByLabelText('Intitulé du poste')).toHaveValue('Développeur Java');
    await userEvent.selectOptions(screen.getByLabelText('Où en êtes-vous ?'), 'Postulé');
    fireEvent.change(screen.getByLabelText('Date de candidature'), { target: { value: '2026-12-20' } });
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer l’offre' }));
    expect(await screen.findByText('/candidate/tracker/t9')).toBeInTheDocument();
    expect(sentBody(call(`post ${LIST}`)!)).toMatchObject({
      title: 'Développeur Java', company: 'Médina Soft', skills: ['Java'], status: 'APPLIED', appliedOn: '2026-12-20', url: 'https://www.linkedin.com/jobs/view/1',
    });
  });

  it('reads at once the offer sent by the extension', async () => {
    sessionStorage.setItem('smartrecruit.shared-offer', JSON.stringify({ url: 'https://jobs.example.com/1', text: 'Développeur Java chez Médina Soft, à Tunis.' }));
    replies['post /ai/external-jobs/read'] = { data: tracked() };
    show();
    expect(await screen.findByLabelText('Intitulé du poste')).toHaveValue('Développeur Java');
    expect(sentBody(call('post /ai/external-jobs/read')!)).toEqual({ url: 'https://jobs.example.com/1', text: 'Développeur Java chez Médina Soft, à Tunis.' });
    expect(sessionStorage).toHaveLength(0);
  });

  it('explains how to install the extension', () => {
    renderAt(<TrackerExtensionPage />, { route: '/candidate/tracker/extension', account });
    expect(screen.getByRole('link', { name: 'Télécharger l’extension' })).toHaveAttribute('href', '/smartrecruit-extension.zip');
    expect(screen.getByLabelText('Adresse de SmartRecruit')).toHaveValue(window.location.origin);
  });

  it('can be filled by hand, and checks the title and the link', async () => {
    replies[`post ${LIST}`] = { status: 503 };
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Remplir moi-même' }));
    await userEvent.type(screen.getByLabelText('Lien de l’offre'), 'keejob');
    const save = () => userEvent.click(screen.getByRole('button', { name: 'Enregistrer l’offre' }));
    await save();
    expect(screen.getByText('Indiquez l’intitulé du poste.')).toBeInTheDocument();
    expect(screen.getByText('Le lien doit commencer par https:// ou http://.')).toBeInTheDocument();
    expect(call(`post ${LIST}`)).toBeUndefined();
    await userEvent.type(screen.getByLabelText('Intitulé du poste'), 'Testeur');
    await userEvent.clear(screen.getByLabelText('Lien de l’offre'));
    await save();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Intitulé du poste')).toHaveValue('Testeur');
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.getByRole('button', { name: 'Lire l’offre avec l’IA' })).toBeInTheDocument();
  });
});

describe('a tracked offer (FE-TRACK-01 to 04)', () => {
  const show = () => renderAt(<TrackedPage />, { route: '/candidate/tracker/t1', path: '/candidate/tracker/:trackedId', account });
  const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));

  it('says when the offer no longer exists', async () => {
    replies[`get ${ONE}`] = { status: 404 };
    show();
    expect(await screen.findByRole('link', { name: 'Revenir à mon suivi' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument();
  });

  it('shows the offer, changes its status and its text, then deletes it', async () => {
    replies[`get ${ONE}`] = { data: tracked() };
    replies[`patch ${ONE}/status`] = { data: tracked({ status: 'OFFER', statusHistory: [...tracked().statusHistory, { status: 'OFFER', changedAt: '2026-12-10T09:00:00Z' }] }) };
    replies[`put ${ONE}`] = { data: tracked({ title: 'Développeur Java senior' }) };
    show();
    expect(await screen.findByRole('link', { name: 'M’entraîner à l’entretien' })).toHaveAttribute('href', '/candidate/tracker/t1/practice');
    expect(screen.getByRole('link', { name: 'Ouvrir l’offre' })).toHaveAttribute('href', tracked().url);
    await userEvent.selectOptions(screen.getByLabelText('Statut'), 'Offre reçue');
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Historique' })).getAllByRole('listitem')).toHaveLength(2));

    await click('Modifier');
    await userEvent.type(screen.getByLabelText('Intitulé du poste'), ' senior');
    await click('Enregistrer');
    expect(await screen.findByRole('heading', { level: 1, name: 'Développeur Java senior' })).toBeInTheDocument();
    expect(sentBody(call(`put ${ONE}`)!)).toMatchObject({ title: 'Développeur Java senior', description: 'Des services Java.', appliedOn: '2026-12-01' });
    await click('Modifier');
    await click('Annuler');

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    await click('Supprimer de mon suivi');
    expect(call(`delete ${ONE}`)).toBeUndefined();
    replies[`delete ${ONE}`] = { status: 503 };
    await click('Supprimer de mon suivi');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    replies[`delete ${ONE}`] = { status: 204 };
    await click('Supprimer de mon suivi');
    expect(await screen.findByText('/candidate/tracker')).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(3);
  });

  it('adds, corrects and deletes a note', async () => {
    const note = { id: 'n1', text: 'Appeler Sonia', createdAt: '2026-12-02T09:00:00Z', updatedAt: '2026-12-02T09:00:00Z' };
    replies[`get ${ONE}`] = { data: tracked({ description: null, skills: [] }) };
    replies[`post ${ONE}/notes`] = { data: tracked({ notes: [note] }) };
    replies[`put ${ONE}/notes/n1`] = { data: tracked({ notes: [{ ...note, text: 'Rappeler Sonia' }] }) };
    replies[`delete ${ONE}/notes/n1`] = { data: tracked() };
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    show();
    await screen.findByLabelText('Nouvelle note');
    const notes = within(screen.getByRole('region', { name: 'Mes notes' }));
    await click('Ajouter la note');
    expect(notes.getByRole('alert')).toHaveTextContent('Écrivez votre note');
    await userEvent.type(notes.getByRole('textbox'), 'Appeler Sonia');
    await click('Ajouter la note');
    expect(await notes.findByRole('listitem')).toHaveTextContent('Appeler Sonia');
    expect(notes.getByRole('textbox')).toHaveValue('');
    await userEvent.click(notes.getByRole('button', { name: 'Modifier' }));
    await userEvent.click(notes.getByRole('button', { name: 'Annuler' }));
    await userEvent.click(notes.getByRole('button', { name: 'Modifier' }));
    fireEvent.change(notes.getByLabelText('Modifier la note'), { target: { value: 'Rappeler Sonia' } });
    await click('Enregistrer la note');
    expect(await notes.findByText('Rappeler Sonia')).toBeInTheDocument();
    replies[`delete ${ONE}/notes/n1`] = { status: 503 };
    await userEvent.click(notes.getByRole('button', { name: 'Supprimer' }));
    expect(await notes.findByRole('alert')).toBeInTheDocument();
    replies[`delete ${ONE}/notes/n1`] = { data: tracked() };
    await userEvent.click(notes.getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(notes.queryByRole('listitem')).not.toBeInTheDocument());
  });

  it('adds, moves, exports and deletes a date', async () => {
    const event = { id: 'e1', type: 'FOLLOW_UP' as const, title: 'Relancer le recruteur', startsAt: '2027-01-05T09:00:00Z', durationMinutes: 15, location: 'https://meet.example.com/a', remindBefore: 0 };
    replies[`get ${ONE}`] = { data: tracked() };
    replies[`post ${ONE}/events`] = { data: tracked({ events: [event] }) };
    replies[`put ${ONE}/events/e1`] = { data: tracked({ events: [{ ...event, title: 'Rappeler', location: 'Tunis' }] }) };
    replies[`delete ${ONE}/events/e1`] = { data: tracked() };
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    show();
    await screen.findByRole('heading', { name: 'Mes dates' });
    await click('Ajouter une date');
    expect(screen.getByLabelText('Titre')).toHaveValue('Entretien');
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Autre date');
    fireEvent.change(screen.getByLabelText('Jour et heure'), { target: { value: '' } });
    await click('Enregistrer la date');
    expect(screen.getByText('Donnez un titre à cette date.')).toBeInTheDocument();
    expect(screen.getByText('Indiquez le jour et l’heure.')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Relance');
    fireEvent.change(screen.getByLabelText('Jour et heure'), { target: { value: '2027-01-05T10:00' } });
    await userEvent.selectOptions(screen.getByLabelText('Durée'), '15 min');
    await userEvent.type(screen.getByLabelText('Lieu ou lien de l’appel'), 'https://meet.example.com/a');
    await click('Enregistrer la date');
    expect(await screen.findByRole('link', { name: event.location })).toBeInTheDocument();
    expect(sentBody(call(`post ${ONE}/events`)!)).toEqual({
      type: 'FOLLOW_UP', title: 'Relancer le recruteur', startsAt: new Date('2027-01-05T10:00').toISOString(), durationMinutes: 15, location: event.location, remindBefore: 0,
    });

    await click('Ajouter Relancer le recruteur à mon agenda');
    const [name, file] = vi.mocked(downloadBlob).mock.calls[0];
    expect(name).toBe('rendez-vous-e1.ics');
    expect(file.type).toContain('text/calendar');

    await click('Modifier Relancer le recruteur');
    await click('Annuler');
    await click('Modifier Relancer le recruteur');
    fireEvent.change(screen.getByLabelText('Titre'), { target: { value: 'Rappeler' } });
    await click('Enregistrer la date');
    expect(await screen.findByText('Rappeler')).toBeInTheDocument();
    replies[`delete ${ONE}/events/e1`] = { status: 503 };
    await click('Supprimer Rappeler');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    replies[`delete ${ONE}/events/e1`] = { data: tracked() };
    await click('Supprimer Rappeler');
    expect(await screen.findByText(/Ajoutez un entretien ou une relance/)).toBeInTheDocument();
  });

  it('compares the CV with the offer when asked', async () => {
    replies[`get ${ONE}`] = { data: tracked() };
    replies['post /ai/external-jobs/t1/match'] = { status: 422, data: { message: 'Ajoutez votre CV à votre profil.' } };
    show();
    await screen.findByRole('heading', { name: 'Votre CV et cette offre' });
    await click('Calculer mon score');
    expect(await screen.findByRole('link', { name: 'Ouvrir mon profil' })).toBeInTheDocument();
    const match = { score: 72, criteria: [{ label: 'Compétences', weight: 1, contribution: 72, explanation: 'Java en commun.' }] };
    replies['post /ai/external-jobs/t1/match'] = { data: { match, missingSkills: ['Kafka'] } };
    await click('Calculer mon score');
    expect(await screen.findByText('Kafka')).toBeInTheDocument();
    expect(screen.getByText('Java en commun.')).toBeInTheDocument();
  });

  it('drafts a letter, then keeps the corrected one', async () => {
    replies[`get ${ONE}`] = { data: tracked() };
    replies['post /ai/external-jobs/t1/cover-letter'] = { data: { letter: 'Madame, Monsieur,', matchedSkills: ['Java'], engine: 'rules' } };
    replies[`put ${ONE}/cover-letter`] = { status: 503 };
    show();
    const letter = await screen.findByLabelText('Votre lettre');
    await click('Rédiger avec l’IA');
    await waitFor(() => expect(letter).toHaveValue('Madame, Monsieur,'));
    await click('Enregistrer la lettre');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    replies[`put ${ONE}/cover-letter`] = { data: tracked({ coverLetter: 'Madame, Monsieur,' }) };
    await click('Enregistrer la lettre');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Enregistrer la lettre' })).not.toBeInTheDocument());
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await click('Copier');
    expect(await screen.findByText('Lettre copiée.')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('Madame, Monsieur,');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await click('Rédiger avec l’IA');
    expect(confirm).toHaveBeenCalled();
    expect(calls.filter((c) => c.url === '/ai/external-jobs/t1/cover-letter')).toHaveLength(1);
  });

  it('practises the interview on the tracked offer (AI-TRACK-02)', async () => {
    replies['post /ai/interview/practice'] = { data: { questions: [{ category: 'TECHNIQUE', question: 'Parlez-moi de Java.', skills: ['Java'] }] } };
    renderAt(<PracticePage external />, { route: '/candidate/tracker/t1/practice', path: '/candidate/tracker/:jobId/practice', account });
    expect(await screen.findByRole('link', { name: 'Offre' })).toHaveAttribute('href', '/candidate/tracker/t1');
    await waitFor(() => expect(sentBody(call('post /ai/interview/practice')!)).toMatchObject({ jobId: 't1', external: true }));
  });
});
