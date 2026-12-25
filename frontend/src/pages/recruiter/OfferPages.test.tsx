import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { httpOffersApi } from '../../api/offers';
import { isoDay } from '../../lib/format';
import { makeAccount, makeApplication, makeCompany, makeJob, makeProfile, makeRecruiterProfile } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { MyOfferLetter, Onboarding, OnboardingItem, TeamOfferLetter } from '../../types';
import { ApplicationsPage } from '../candidate/ApplicationsPage';
import { MyOfferPage } from '../candidate/MyOfferPage';
import { OfferPage } from './OfferPage';
import { OffersPage } from './OffersPage';
import { OfferTemplatesPage } from './OfferTemplatesPage';

vi.mock('../../lib/csv', async (original) => ({ ...(await original<object>()), downloadBlob: vi.fn() }));

const recruiter = makeAccount('RECRUITER', { id: 'recruiter-id' });
const candidate = makeAccount('CANDIDATE', { id: 'c1' });
const terms = {
  jobTitle: 'Développeur backend', contractType: 'CDI' as const, salary: 3600, startDate: isoDay(30), endDate: null, trialMonths: 6,
  location: 'Tunis', benefits: 'Mutuelle', answerBy: isoDay(7),
};
const event = { at: '2026-12-20T08:00:00Z', actorId: 'recruiter-id', revision: 1, message: null, salary: null, startDate: null };
const team = (overrides: Partial<TeamOfferLetter> = {}): TeamOfferLetter => ({
  id: 'l1', applicationId: 'app-1', jobId: 'job-1', candidateId: 'c1', status: 'SENT', expired: false, revision: 1, terms,
  content: 'Bonjour {candidat}', history: [{ ...event, type: 'SENT' }], createdBy: 'recruiter-id',
  sent: { revision: 1, terms, text: 'Bonjour Amira', at: event.at, by: 'recruiter-id', signatory: 'Olfa', companyName: 'Fret', candidateName: 'Amira' },
  createdAt: event.at, updatedAt: event.at, signedAt: null, signerName: null, documentHash: null, ...overrides,
});
const mine = (overrides: Partial<MyOfferLetter> = {}): MyOfferLetter => ({
  id: 'l1', applicationId: 'app-1', jobId: 'job-1', status: 'SENT', expired: false, revision: 1, terms, text: 'Bonjour Amira', sentAt: event.at,
  companyName: 'Fret', signatory: 'Olfa', history: [{ ...event, actorId: null, type: 'SENT' }], signedAt: null, signerName: null, documentHash: null, ...overrides,
});
const item = (overrides: Partial<OnboardingItem> = {}): OnboardingItem => ({
  id: 'i1', kind: 'DOCUMENT', title: 'Pièce d’identité', description: null, forCandidate: true, assigneeId: null, dueOn: isoDay(-1),
  status: 'TODO', comment: null, fileName: null, fileSize: null, completedAt: null, ...overrides,
});
const arrival = (...items: OnboardingItem[]): Onboarding => ({
  id: 'l1', applicationId: 'app-1', jobId: 'job-1', candidateId: 'c1', responsibleId: 'recruiter-id', jobTitle: 'Développeur backend',
  startDate: isoDay(30), canReadDocuments: true, items,
});

let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const last = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).at(-1)!;

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  replies = {
    'get /users/companies/me': { data: makeCompany({ id: 'company-1', name: 'Fret', members: ['recruiter-id', 'colleague'], owners: ['recruiter-id'] }) },
    'get /users/recruiters/recruiter-id': { data: makeRecruiterProfile({ id: 'recruiter-id', firstName: 'Olfa', lastName: 'Ben Ali' }) },
    'get /users/recruiters/colleague': { data: makeRecruiterProfile({ id: 'colleague', firstName: 'Rami', lastName: 'Sassi' }) },
    'get /users/candidates/c1': { data: makeProfile({ id: 'c1', firstName: 'Amira', lastName: 'Trabelsi' }) },
    'get /jobs/job-1': { data: makeJob({ salaryMin: 3200 }) },
    'get /applications': { data: [makeApplication({ id: 'app-1', candidateId: 'c1', status: 'ACCEPTED' })] },
    'get /applications/offer-letters': { data: [] },
    'get /applications/offer-templates': { data: [{ id: 't1', name: 'Standard', content: 'Bonjour {candidat}, {salaire}', updatedAt: event.at }] },
    'get /applications/onboardings': { data: [] },
    'get /applications/onboardings/me': { data: [] },
    'get /applications/onboarding-template': { data: [{ kind: 'TASK', title: 'Badge', description: null, forCandidate: false, assigneeId: null, dueDays: -1 }] },
  };
  calls = mockHttp((config) => replies[`${config.method} ${config.url}`] ?? { data: [] });
});

const openOffer = (search = '?job=job-1') => renderAt(<OfferPage />, { route: `/recruiter/offers/app-1${search}`, path: '/recruiter/offers/:applicationId', account: recruiter });
const openMine = () => renderAt(<MyOfferPage />, { route: '/candidate/offers/app-1', path: '/candidate/offers/:applicationId', account: candidate });

describe('OfferPage (FE-OFFER-01)', () => {
  it('writes the letter from a template and sends it', async () => {
    replies['post /applications/offer-letters'] = { status: 201, data: team({ status: 'DRAFT', sent: null, history: [] }) };
    replies['post /applications/offer-letters/l1/submission'] = { data: team() };
    openOffer();
    expect(await screen.findByLabelText('Salaire brut mensuel (TND)')).toHaveValue('3200');
    expect(within(screen.getByRole('document')).getByText(/Bonjour Amira Trabelsi, 3.200 TND/)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Salaire brut mensuel (TND)'));
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer au candidat' }));
    expect(await screen.findByText('Corrigez les champs signalés.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Salaire brut mensuel (TND)'), '3600');
    await userEvent.type(screen.getByLabelText('Texte de la lettre'), ' {{prime}');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer au candidat' }));
    expect(await screen.findByText(/Complétez ou retirez ces champs/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Modèle'), 't1');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer au candidat' }));
    expect(await screen.findByText(/En attente de la réponse du candidat/)).toBeInTheDocument();
    expect(sentBody(last('post', '/applications/offer-letters'))).toMatchObject({ applicationId: 'app-1', terms: { salary: 3600, endDate: null }, content: 'Bonjour {candidat}, {salaire}' });
    expect(sentBody(last('post', '/applications/offer-letters/l1/submission'))).toEqual({ revision: 1 });
  });

  it('keeps and deletes a draft returned by an owner', async () => {
    const draft = team({ status: 'DRAFT', sent: null, history: [{ ...event, type: 'SUBMITTED' }, { ...event, type: 'RETURNED', message: 'Salaire trop bas' }] });
    replies['get /applications/offer-letters'] = { data: [draft] };
    replies['put /applications/offer-letters/l1'] = { data: { ...draft, revision: 2 } };
    openOffer('');
    expect((await screen.findAllByText('Salaire trop bas')).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }));
    expect(await screen.findByText('Brouillon enregistré.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer le brouillon' }));
    expect(await screen.findByText('Brouillon supprimé.')).toBeInTheDocument();
  });

  it('is approved, or returned, by an owner', async () => {
    replies['get /applications/offer-letters'] = { data: [team({ status: 'PENDING_APPROVAL', sent: null })] };
    replies['post /applications/offer-letters/l1/approval'] = { status: 409, data: { message: 'La proposition a changé' } };
    openOffer();
    await userEvent.click(await screen.findByRole('button', { name: 'Demander une correction' }));
    await userEvent.click(screen.getByRole('button', { name: 'Renvoyer à l’auteur' }));
    expect(screen.getByText('Écrivez un message.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Ce qui est à corriger'), 'Le lieu');
    await userEvent.click(screen.getByRole('button', { name: 'Renvoyer à l’auteur' }));
    expect(await screen.findByText('La proposition a changé')).toBeInTheDocument();
    replies['post /applications/offer-letters/l1/approval'] = { data: team() };
    await userEvent.click(screen.getByRole('button', { name: 'Valider et envoyer' }));
    expect(await screen.findByText(/En attente de la réponse/)).toBeInTheDocument();
    expect(sentBody(last('post', '/applications/offer-letters/l1/approval'))).toMatchObject({ revision: 1, approved: true });
  });

  it('answers a negotiation, changes the terms, or withdraws', async () => {
    replies['get /applications/offer-letters'] = {
      data: [
        team({ status: 'NEGOTIATING', history: [{ ...event, type: 'SENT' }, { ...event, actorId: 'c1', type: 'NEGOTIATED', message: 'Plus ?', salary: 4000, startDate: '2027-03-01' }] }),
        team({ id: 'l0', status: 'DECLINED' }),
      ],
    };
    replies['post /applications/offer-letters/l1/reply'] = { data: team() };
    replies['post /applications/offer-letters/l1/withdrawal'] = { data: team({ status: 'WITHDRAWN' }) };
    openOffer('');
    expect(await screen.findByText(/Salaire souhaité : 4.000 TND/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Changer les conditions' }));
    expect(screen.getByText(/garde la version précédente/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    await userEvent.click(screen.getByRole('button', { name: 'Garder les conditions' }));
    await userEvent.type(screen.getByLabelText('Votre réponse au candidat'), 'Non');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la réponse' }));
    expect(await screen.findByText('Réponse envoyée au candidat.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retirer la proposition' }));
    await userEvent.type(screen.getByLabelText('Explication pour le candidat'), 'Budget');
    await userEvent.click(screen.getByRole('button', { name: 'Retirer la proposition' }));
    expect(await screen.findByLabelText('Texte de la lettre')).toBeInTheDocument(); // ready for a new one
    expect(screen.getByText('Échanges précédents')).toBeInTheDocument();
  });

  it('follows the arrival once signed', async () => {
    replies['get /applications/offer-letters'] = { data: [team({ status: 'SIGNED', signedAt: event.at, signerName: 'Amira Trabelsi' })] };
    replies['get /applications/onboardings'] = {
      data: [arrival(item({ status: 'SUBMITTED', fileName: 'cin.pdf', fileSize: 2048 }), item({ id: 'i2', kind: 'TASK', title: 'Badge', forCandidate: false, assigneeId: 'colleague' }))],
    };
    replies['post /applications/onboarding-items/i1/review'] = { data: item({ status: 'DONE', fileName: 'cin.pdf' }) };
    replies['patch /applications/onboarding-items/i2'] = { data: item({ id: 'i2', kind: 'TASK', title: 'Badge', forCandidate: false, assigneeId: 'colleague', status: 'DONE' }) };
    replies['post /applications/onboardings/l1/items'] = { status: 201, data: item({ id: 'i3', title: 'Permis' }) };
    openOffer('');
    expect(await screen.findByText(/Signée par Amira Trabelsi/)).toBeInTheDocument();
    expect(await screen.findByText(/Rami Sassi/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Télécharger cin.pdf' }));
    await userEvent.click(screen.getByRole('button', { name: 'Télécharger le document signé' }));
    await waitFor(() => expect(last('get', '/applications/offer-letters/l1/pdf').responseType).toBe('blob'));
    await userEvent.click(screen.getByRole('button', { name: 'Accepter Pièce d’identité' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Badge' }));
    expect(await screen.findByText('2 / 2 terminés')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un élément' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(screen.getByText('Indiquez un titre et une date.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Titre'), 'Permis');
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'DOCUMENT');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(await screen.findByText('Permis')).toBeInTheDocument();
    expect(sentBody(last('post', '/applications/onboardings/l1/items'))).toMatchObject({ kind: 'DOCUMENT', forCandidate: true, assigneeId: null });
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer Permis' }));
    await waitFor(() => expect(screen.queryByText('Permis')).not.toBeInTheDocument());
  });

  it('explains where an offer starts', async () => {
    openOffer('');
    expect(await screen.findByText('Aucune proposition ici')).toBeInTheDocument();
  });
});

describe('OffersPage and OfferTemplatesPage', () => {
  it('lists what waits, and my tasks', async () => {
    replies['get /applications/offer-letters'] = {
      data: [team({ status: 'PENDING_APPROVAL' }), team({ id: 'l2', expired: true }), team({ id: 'l3', status: 'SIGNED' })],
    };
    replies['get /applications/onboardings'] = {
      data: [arrival(item({ status: 'SUBMITTED' }), item({ id: 'i2', kind: 'TASK', title: 'Badge', assigneeId: 'recruiter-id', forCandidate: false }), item({ id: 'i3', title: 'Diplôme' }))],
    };
    renderAt(<OffersPage />, { route: '/recruiter/offers', account: recruiter });
    expect(await screen.findByRole('region', { name: 'À valider' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'En cours' })).getByText('Délai dépassé')).toBeInTheDocument();
    const tasks = within(screen.getByRole('region', { name: 'Mes tâches d’accueil' }));
    expect(tasks.getAllByRole('link').map((l) => l.textContent)).toEqual(['Pièce d’identité', 'Badge']);
  });

  it('is empty at first, and needs a company', async () => {
    const view = renderAt(<OffersPage />, { route: '/recruiter/offers', account: recruiter });
    expect(await screen.findByText('Aucune proposition pour l’instant')).toBeInTheDocument();
    view.unmount();
    replies['get /users/companies/me'] = { status: 404 };
    replies['get /applications/offer-templates'] = { status: 403 };
    renderAt(<OfferTemplatesPage />, { route: '/recruiter/offers/templates', account: recruiter });
    expect(await screen.findByText('Présentez d’abord votre entreprise')).toBeInTheDocument();
  });

  it('edits the letters and the checklist', async () => {
    replies['post /applications/offer-templates'] = { status: 201, data: { id: 't2', name: 'CDD', content: 'x', updatedAt: event.at } };
    renderAt(<OfferTemplatesPage />, { route: '/recruiter/offers/templates', account: recruiter });
    await userEvent.click(await screen.findByRole('button', { name: 'Nouveau modèle' }));
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByText('Donnez un nom et un texte au modèle.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Nom'), 'CDD');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('CDD')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer Standard' }));
    await waitFor(() => expect(screen.queryByText('Standard')).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un document' }));
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la liste' }));
    expect(screen.getByText('Donnez un titre à chaque élément.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Document à fournir'), 'RIB');
    await userEvent.selectOptions(screen.getByLabelText('Confiée à'), 'colleague');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la liste' }));
    expect(await screen.findByText('Liste d’arrivée enregistrée.')).toBeInTheDocument();
    expect(sentBody(last('put', '/applications/onboarding-template'))).toMatchObject({
      items: [{ title: 'Badge', assigneeId: 'colleague' }, { kind: 'DOCUMENT', title: 'RIB', forCandidate: true, dueDays: -7 }],
    });
    await userEvent.click(screen.getByRole('button', { name: 'Retirer l’élément 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter une tâche' }));
    expect(screen.getByLabelText('Tâche')).toHaveValue('');
  });
});

describe('MyOfferPage (FE-OFFER-02, FE-OFFER-03)', () => {
  it('discusses, accepts, then signs', async () => {
    replies['get /applications/offer-letters/me'] = { data: [mine()] };
    replies['post /applications/offer-letters/l1/negotiation'] = { data: mine({ status: 'NEGOTIATING' }) };
    replies['post /applications/offer-letters/l1/acceptance'] = { data: mine({ status: 'ACCEPTED' }) };
    replies['post /applications/offer-letters/l1/signature'] = { data: mine({ status: 'SIGNED', signedAt: event.at, signerName: 'Amira Trabelsi' }) };
    openMine();
    await userEvent.click(await screen.findByRole('button', { name: 'Discuter des conditions' }));
    await userEvent.type(screen.getByLabelText('Salaire souhaité en TND (facultatif)'), 'abc');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer ma demande' }));
    expect(screen.getByText('Expliquez votre demande.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Votre demande'), 'Un peu plus ?');
    await userEvent.clear(screen.getByLabelText('Salaire souhaité en TND (facultatif)'));
    await userEvent.type(screen.getByLabelText('Salaire souhaité en TND (facultatif)'), '4000');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer ma demande' }));
    expect(await screen.findByText(/toujours accepter la proposition telle quelle/)).toBeInTheDocument();
    expect(sentBody(last('post', '/applications/offer-letters/l1/negotiation'))).toEqual({ revision: 1, message: 'Un peu plus ?', salary: 4000, startDate: null });

    await userEvent.click(screen.getByRole('button', { name: 'Accepter la proposition' }));
    const sign = await screen.findByRole('button', { name: 'Signer la proposition' });
    await userEvent.click(sign);
    expect(screen.getByText('Saisissez votre nom complet.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Votre nom complet'), 'Amira Trabelsi');
    await userEvent.click(sign);
    expect(screen.getByText('Cochez la case pour confirmer votre signature.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox'));
    replies['get /applications/onboardings/me'] = { data: [arrival(item({ comment: 'Illisible' }))] };
    replies['post /applications/onboarding-items/i1/file'] = { data: item({ status: 'SUBMITTED', fileName: 'cin.pdf', fileSize: 10 }) };
    await userEvent.click(sign);
    expect(await screen.findByText('Préparer mon arrivée')).toBeInTheDocument();
    expect(sentBody(last('post', '/applications/offer-letters/l1/signature'))).toEqual({ revision: 1, fullName: 'Amira Trabelsi', consent: true });

    expect(screen.getByText('À renvoyer : Illisible')).toBeInTheDocument();
    const input = screen.getByLabelText(/Envoyer le document/);
    await userEvent.upload(input, new File(['x'], 'a.txt', { type: 'text/plain' }), { applyAccept: false });
    expect(screen.getByText('Choisissez un PDF, un JPG ou un PNG.')).toBeInTheDocument();
    await userEvent.upload(input, new File(['x'], 'cin.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText('En vérification')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Télécharger le document signé' }));
  });

  it('declines, and explains the other states', async () => {
    replies['get /applications/offer-letters/me'] = { data: [mine({ status: 'REVISING' })] };
    replies['post /applications/offer-letters/l1/refusal'] = { data: mine({ status: 'DECLINED' }) };
    openMine();
    expect(await screen.findByText(/prépare une nouvelle version/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accepter la proposition' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Décliner la proposition' }));
    await userEvent.click(screen.getByRole('button', { name: 'Décliner la proposition' }));
    expect(await screen.findByText('Vous avez décliné cette proposition.')).toBeInTheDocument();
  });

  it('cannot accept after the deadline', async () => {
    replies['get /applications/offer-letters/me'] = { data: [mine({ expired: true })] };
    openMine();
    expect(await screen.findByText('Délai dépassé')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accepter la proposition' })).not.toBeInTheDocument();
  });

  it('is reached from the accepted application', async () => {
    replies['get /applications/me'] = { data: [makeApplication({ id: 'app-1', status: 'ACCEPTED' })] };
    replies['get /applications/app-1/messages'] = { data: { open: false, messages: [] } };
    replies['get /applications/offer-letters/me'] = { data: [mine()] };
    renderAt(<ApplicationsPage />, { route: '/candidate/applications', account: candidate });
    expect(await screen.findByRole('link', { name: 'Lire la proposition' })).toHaveAttribute('href', '/candidate/offers/app-1');
  });

  it('says when there is nothing yet', async () => {
    replies['get /applications/offer-letters/me'] = { data: [] };
    openMine();
    expect(await screen.findByText('Aucune proposition pour cette candidature')).toBeInTheDocument();
    replies['put /applications/offer-templates/t1'] = { data: { id: 't1' } };
    expect(await httpOffersApi.saveTemplate({ id: 't1', name: 'a', content: 'b' })).toEqual({ id: 't1' });
  });
});
