import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applicationsApi } from '../../api/applications';
import { db } from '../../api/mock/store';
import { EMAIL, loginAs, resetDb } from '../../test/mockDb';
import { renderAt } from '../../test/render';
import { AdminReviewsPage } from '../admin/AdminReviewsPage';
import { LoginPage } from '../auth/LoginPage';
import { RegisterPage } from '../auth/RegisterPage';
import { ApplicationsPage } from '../candidate/ApplicationsPage';
import { CompanyPage } from '../candidate/CompanyPage';
import { CompanyProfilePage } from '../recruiter/CompanyProfilePage';
import { NewJobPage } from '../recruiter/NewJobPage';
import { SharedCompanyPage, SharedJobPage } from './SharedPages';

// These screens run against the in-browser backend: the whole path of the feature, without the network.
vi.mock('../../api/companies', async (original) => ({
  ...(await original<typeof import('../../api/companies')>()),
  companiesApi: (await import('../../api/mock/companies')).mockCompaniesApi,
}));
vi.mock('../../api/jobs', async (original) => ({
  ...(await original<typeof import('../../api/jobs')>()),
  jobsApi: (await import('../../api/mock/jobs')).mockJobsApi,
}));
vi.mock('../../api/reviews', async (original) => ({
  ...(await original<typeof import('../../api/reviews')>()),
  reviewsApi: (await import('../../api/mock/reviews')).mockReviewsApi,
}));
vi.mock('../../api/candidates', async (original) => ({
  ...(await original<typeof import('../../api/candidates')>()),
  candidatesApi: (await import('../../api/mock/candidates')).mockCandidatesApi,
}));
vi.mock('../../api/applications', async (original) => ({
  ...(await original<typeof import('../../api/applications')>()),
  applicationsApi: (await import('../../api/mock/applications')).mockApplicationsApi,
}));

const fret = () => db.companies[0];
const offer = () => db.jobs[0];
const toast = (text: string) => screen.findByText(text, { selector: '.toast' });

beforeEach(() => {
  resetDb();
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

describe('shared links (FE-JOB-06)', () => {
  const showJob = (account: ReturnType<typeof loginAs> | null = null) =>
    renderAt(<SharedJobPage />, { route: `/jobs/${offer().id}`, path: '/jobs/:jobId', account });
  const showCompany = (account: ReturnType<typeof loginAs> | null = null) =>
    renderAt(<SharedCompanyPage />, { route: `/companies/${fret().id}`, path: '/companies/:companyId', account });

  it('shows the offer to a visitor, who applies there or logs in and comes back to it', async () => {
    showJob();
    expect(await screen.findByRole('heading', { level: 1, name: offer().title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Postuler' })).toHaveAttribute('href', `/jobs/${offer().id}/apply`);
    expect(screen.getByRole('link', { name: 'J’ai déjà un compte' })).toHaveAttribute('href', `/login?next=${encodeURIComponent(`/jobs/${offer().id}`)}`);
    expect(await screen.findByRole('heading', { name: 'À propos de Carthage Fret' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Carthage Fret' })[0]).toHaveAttribute('href', `/companies/${fret().id}`);
    expect(screen.queryByText('Voir mon score expliqué')).not.toBeInTheDocument();
    expect(screen.queryByText(/Vous :/)).not.toBeInTheDocument();
  });

  it('shows the company and its offers to a visitor, with an invitation to log in for the reviews', async () => {
    showCompany();
    expect(await screen.findByRole('heading', { level: 1, name: 'Carthage Fret' })).toBeInTheDocument();
    expect(screen.getByText('Le fret, suivi de bout en bout.')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Se connecter' })).toHaveLength(1);
    expect(await screen.findByRole('link', { name: new RegExp(offer().title) })).toHaveAttribute('href', `/jobs/${offer().id}`);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says when the offer is not public', async () => {
    renderAt(<SharedJobPage />, { route: `/jobs/${db.jobs[2].id}`, path: '/jobs/:jobId' });
    expect(await screen.findByText('Offre introuvable')).toBeInTheDocument();
  });

  it('sends a candidate to their own space, and shows a recruiter the public view', async () => {
    const view = showJob(loginAs(EMAIL.candidate));
    expect(screen.getByTestId('location')).toHaveTextContent(`/candidate/jobs/${offer().id}`);
    view.unmount();
    showCompany(loginAs(EMAIL.recruiter));
    expect(await screen.findByRole('link', { name: new RegExp(offer().title) })).toHaveAttribute('href', `/jobs/${offer().id}`);
  });

  it('copies the public address, or shows it when the clipboard is refused', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    showJob();
    await user.click(await screen.findByRole('button', { name: 'Copier le lien' }));
    expect(write).toHaveBeenCalledWith(`${location.origin}/jobs/${offer().id}?src=share`);
    expect(await toast('Lien copié : il s’ouvre sans compte.')).toBeInTheDocument();
    write.mockRejectedValue(new Error('denied'));
    await user.click(screen.getByRole('button', { name: 'Copier le lien' }));
    expect(await screen.findByLabelText('Lien à copier')).toHaveValue(`${location.origin}/jobs/${offer().id}?src=share`);
  });

  it('keeps the destination between login and registration', async () => {
    const user = userEvent.setup();
    const view = renderAt(<LoginPage />, { route: '/login?next=%2Fjobs%2F1' });
    expect(screen.getByRole('link', { name: 'Inscription' })).toHaveAttribute('href', '/register?next=%2Fjobs%2F1');
    view.unmount();
    renderAt(<RegisterPage />, { route: '/register?next=%2Fjobs%2F1' });
    expect(screen.getByRole('link', { name: 'Connexion' })).toHaveAttribute('href', '/login?next=%2Fjobs%2F1');
    await user.type(screen.getByLabelText('Email'), 'a@b.tn');
    await user.type(screen.getByLabelText('Mot de passe'), 'motdepasse');
    await user.click(screen.getByRole('button', { name: 'Créer mon compte' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/login?next=%2Fjobs%2F1&registered=1'));
  });
});

describe('company page of a candidate', () => {
  const show = () =>
    renderAt(<CompanyPage />, { route: `/candidate/companies/${fret().id}`, path: '/candidate/companies/:companyId', account: loginAs(EMAIL.candidate) });

  it('shows the facts, the values, the testimonials and the brand colour (FE-COMP-11, 12, 15)', async () => {
    show();
    const facts = within(await screen.findByRole('region', { name: 'En bref' }));
    expect(facts.getByText('51 à 200 personnes')).toBeInTheDocument();
    expect(facts.getByText('2009')).toBeInTheDocument();
    expect(facts.getByRole('link', { name: 'carthage-fret.demo.tn' })).toHaveAttribute('rel', 'noopener noreferrer');
    expect(facts.getByRole('link', { name: 'LinkedIn' })).toBeInTheDocument();
    expect(screen.getByText('Apprendre chaque semaine')).toBeInTheDocument();
    expect(screen.getByText('Leïla Mansour')).toBeInTheDocument();
    expect(document.querySelector('.page.branded')).not.toBeNull();
  });

  it('highlights the technologies of the profile (FE-COMP-16)', async () => {
    show();
    const stack = within(await screen.findByRole('list', { name: 'Technologies' }));
    const known = db.profiles[0].skills.map((s) => s.name);
    const shared = fret().technologies!.filter((t) => known.includes(t));
    expect(shared.length).toBeGreaterThan(0);
    await waitFor(() => expect(stack.getAllByText('(dans votre profil)')).toHaveLength(shared.length));
  });

  it('opens the photos full screen and moves between them with the arrows (FE-COMP-15)', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Agrandir la photo 1 sur 2' }));
    const dialog = screen.getByRole('dialog', { name: 'Photos de Carthage Fret' });
    expect(within(dialog).getByRole('img')).toHaveAccessibleName('Carthage Fret, photo 1 sur 2');
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(within(dialog).getByRole('img')).toHaveAccessibleName('Carthage Fret, photo 2 sur 2');
    await user.click(within(dialog).getByRole('button', { name: 'Suivante' }));
    fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    expect(within(dialog).getByText('2 / 2')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('embeds the video without autoplay', async () => {
    fret().videoUrl = 'https://youtu.be/dQw4w9WgXcQ';
    show();
    const video = await screen.findByTitle('Vidéo de présentation de Carthage Fret');
    expect(video).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(video.getAttribute('allow')).not.toContain('autoplay');
  });

  it('shows the averages and the reviews, and reports one (FE-COMP-06)', async () => {
    const user = userEvent.setup();
    show();
    const reviews = within(await screen.findByRole('region', { name: 'Avis de candidats' }));
    expect(await reviews.findByText('4,5')).toBeInTheDocument();
    expect(reviews.getByText('Déroulement du recrutement')).toBeInTheDocument();
    expect(reviews.getByText(/le salaire annoncé dès le premier appel/)).toBeInTheDocument();
    await user.click(reviews.getByRole('button', { name: 'Signaler cet avis' }));
    await user.click(reviews.getByRole('button', { name: 'Envoyer le signalement' }));
    expect(reviews.getByRole('alert')).toHaveTextContent('Dites en quelques mots');
    await user.type(reviews.getByLabelText('Motif du signalement'), 'Faux avis');
    await user.click(reviews.getByRole('button', { name: 'Envoyer le signalement' }));
    expect(await reviews.findByText('Vous avez signalé cet avis.')).toBeInTheDocument();
    expect(db.reviews[0].reportReason).toBe('Faux avis');
  });
});

describe('reviews, from the candidate to the admin (FE-COMP-06)', () => {
  it('gives a review on a finished application, then an admin publishes it', async () => {
    const user = userEvent.setup();
    const finished = db.applications.find((a) => a.candidateId === loginAs(EMAIL.candidate).id && a.status === 'REJECTED')!;
    const view = renderAt(<ApplicationsPage />, { route: `/candidate/applications?id=${finished.id}`, account: loginAs(EMAIL.candidate) });
    await user.click(await screen.findByRole('button', { name: 'Donner mon avis' }));
    await user.click(screen.getByRole('button', { name: 'Envoyer mon avis' }));
    expect(screen.getAllByText('Choisissez une note.')).toHaveLength(4);
    for (const group of screen.getAllByRole('group').filter((g) => g.classList.contains('rating'))) {
      await user.click(within(group).getByRole('radio', { name: '4 sur 5' }));
    }
    await user.type(screen.getByLabelText('Commentaire'), 'Réponse rapide.');
    await user.click(screen.getByRole('button', { name: 'Envoyer mon avis' }));
    expect(await screen.findByText('En attente de modération')).toBeInTheDocument();
    view.unmount();

    const admin = loginAs(EMAIL.admin);
    renderAt(<AdminReviewsPage />, { route: '/admin/reviews', account: admin });
    const card = (await screen.findByText('Réponse rapide.')).closest('li')!;
    await user.click(within(card).getByRole('button', { name: 'Publier' }));
    expect(await toast('Avis publié.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Réponse rapide.')).not.toBeInTheDocument());
    expect(db.reviews.at(-1)!.status).toBe('PUBLISHED');
  });

  it('does not offer it before the decision', async () => {
    const account = loginAs(EMAIL.candidate);
    const open = (await applicationsApi.mine()).find((a) => a.status === 'RECEIVED')!;
    renderAt(<ApplicationsPage />, { route: `/candidate/applications?id=${open.id}`, account });
    expect(await screen.findByRole('heading', { name: 'Historique' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Donner mon avis' })).not.toBeInTheDocument();
  });

  it('hides a reported review with a reason', async () => {
    const user = userEvent.setup();
    Object.assign(db.reviews[0], { reportedAt: '2026-10-14T09:00:00Z', reportReason: 'Insultant' });
    renderAt(<AdminReviewsPage />, { route: '/admin/reviews', account: loginAs(EMAIL.admin) });
    await user.selectOptions(screen.getByLabelText('Afficher'), 'REPORTED');
    expect(await screen.findByText('Insultant')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Masquer…' }));
    await user.type(screen.getByLabelText('Motif (facultatif)'), 'Propos insultants');
    await user.click(screen.getByRole('button', { name: 'Masquer l’avis' }));
    expect(await screen.findByText('Aucun avis dans cette liste')).toBeInTheDocument();
    expect(db.reviews[0]).toMatchObject({ status: 'HIDDEN', moderationReason: 'Propos insultants' });
  });
});

describe('recruiter side', () => {
  const showProfile = () => renderAt(<CompanyProfilePage />, { route: '/recruiter/company', account: loginAs(EMAIL.recruiter) });

  it('edits the brand, the facts and a testimonial (FE-COMP-11, 12, 15)', async () => {
    const user = userEvent.setup();
    showProfile();
    const color = await screen.findByLabelText('Couleur de marque');
    expect(screen.getByText(/elle est assombrie sur les boutons/)).toBeInTheDocument();
    await user.clear(color);
    await user.type(color, '#12');
    await user.clear(screen.getByLabelText('Année de création'));
    await user.type(screen.getByLabelText('Année de création'), '2999');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByText(/Une couleur hexadécimale/)).toBeInTheDocument();
    expect(screen.getByText(/Une année entre 1800/)).toBeInTheDocument();

    await user.clear(color);
    await user.type(color, '#0B6E4F');
    await user.clear(screen.getByLabelText('Année de création'));
    await user.type(screen.getByLabelText('Année de création'), '2001');
    await user.type(screen.getByLabelText('Technologies'), 'spring boot,Rust{Enter}');
    await user.click(screen.getByRole('button', { name: 'Retirer le témoignage 1' }));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await toast('Entreprise enregistrée.')).toBeInTheDocument();
    expect(fret()).toMatchObject({ brandColor: '#0b6e4f', foundedYear: 2001 });
    expect(fret().technologies).toContain('Rust');
    expect(fret().testimonials).toHaveLength(1);
    expect(fret().photos).toHaveLength(2);
  });

  it('reorders the photos with the keyboard and by dragging, adds and deletes one (FE-COMP-15)', async () => {
    const user = userEvent.setup();
    const [first, second] = fret().photos!.map((p) => p.id);
    const order = () => fret().photos!.map((p) => p.id);
    showProfile();
    (await screen.findByRole('button', { name: 'Reculer la photo 1' })).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Photo déplacée en position 2 sur 2.')).toBeInTheDocument();
    expect(order()).toEqual([second, first]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Avancer la photo 2' })).toHaveFocus());

    const items = () => [...document.querySelectorAll('.photo-manager > li')];
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' };
    fireEvent.dragStart(items()[0], { dataTransfer });
    fireEvent.dragOver(items()[1], { dataTransfer });
    fireEvent.drop(items()[1], { dataTransfer });
    await waitFor(() => expect(order()).toEqual([first, second]));

    const input = screen.getByLabelText('Ajouter des photos');
    await waitFor(() => expect(input).toBeEnabled());
    await user.upload(input, new File(['x'], 'equipe.png', { type: 'image/png' }));
    await waitFor(() => expect(order()).toHaveLength(3));
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.gif', { type: 'image/gif' })] } });
    expect(await screen.findByText(/« a.gif » : Choisissez une image/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Supprimer la photo 3' }));
    await waitFor(() => expect(order()).toEqual([first, second]));
  });

  it('adds, edits and deletes a site, unless a published offer uses it (FE-COMP-13)', async () => {
    const user = userEvent.setup();
    showProfile();
    await user.click(await screen.findByRole('button', { name: 'Ajouter un site' }));
    await user.click(screen.getByRole('button', { name: 'Enregistrer le site' }));
    expect(screen.getByText('La ville est obligatoire.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Nom du site'), 'Sfax');
    await user.type(screen.getByLabelText('Adresse'), 'Port');
    await user.type(screen.getByLabelText('Ville'), 'Sfax');
    await user.click(screen.getByRole('button', { name: 'Enregistrer le site' }));
    await user.click(await screen.findByRole('button', { name: 'Modifier le site Sfax' }));
    await user.type(screen.getByLabelText('Nom du site'), ' Sud');
    await user.click(screen.getByRole('button', { name: 'Enregistrer le site' }));
    await user.click(await screen.findByRole('button', { name: 'Supprimer le site Sfax Sud' }));
    await user.click(screen.getByRole('button', { name: 'Oui, supprimer' }));
    await waitFor(() => expect(fret().sites).toHaveLength(2));

    await user.click(screen.getByRole('button', { name: 'Supprimer le site Siège' }));
    await user.click(screen.getByRole('button', { name: 'Oui, supprimer' }));
    expect(await screen.findByText(/utilisé par une offre publiée/)).toBeInTheDocument();
  });

  it('fills the location of an offer from the chosen site (FE-COMP-13)', async () => {
    const user = userEvent.setup();
    renderAt(<NewJobPage />, { route: '/recruiter/jobs/new', account: loginAs(EMAIL.recruiter) });
    await user.selectOptions(await screen.findByLabelText('Site'), 'Terminal (Radès)');
    expect(screen.getByLabelText('Lieu')).toHaveValue('Zone portuaire, quai 7, Radès');
    expect(screen.getByLabelText('Lieu')).toHaveAttribute('readonly');
    await user.selectOptions(screen.getByLabelText('Site'), '');
    await user.clear(screen.getByLabelText('Lieu'));
    await user.type(screen.getByLabelText('Lieu'), 'Gabès');
    expect(screen.getByLabelText('Lieu')).toHaveValue('Gabès');
  });
});
