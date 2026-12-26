import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '../../api/auth';
import { candidatesApi } from '../../api/candidates';
import { db } from '../../api/mock/store';
import { AuthProvider } from '../../auth/AuthProvider';
import { ToastProvider } from '../../components/ui/ToastProvider';
import { widgetSnippet } from '../../lib/careers';
import { LocationProbe } from '../../test/LocationProbe';
import { EMAIL, loginAs, resetDb } from '../../test/mockDb';
import { renderAt } from '../../test/render';
import { ApplicationsPage } from '../candidate/ApplicationsPage';
import { CompanyProfilePage } from '../recruiter/CompanyProfilePage';
import { CareerSitePage } from './CareerSitePage';
import { EmbeddedJobsPage } from './EmbeddedJobsPage';
import { QuickApplyPage } from './QuickApplyPage';
import { JobBoardPage } from './SharedPages';

// Against the in-browser backend: the whole path of the feature, without the network.
vi.mock('../../api/auth', async (original) => ({
  ...(await original<typeof import('../../api/auth')>()),
  authApi: (await import('../../api/mock/auth')).mockAuthApi,
}));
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
const published = () => db.jobs.filter((j) => j.status === 'PUBLISHED');

beforeEach(() => {
  resetDb();
  vi.restoreAllMocks();
});

describe('job board (FE-JOB-25)', () => {
  it('lets a visitor search, without the actions of a candidate', async () => {
    renderAt(<JobBoardPage />, { route: '/jobs' });
    expect(await screen.findByRole('link', { name: new RegExp(offer().title) })).toHaveAttribute('href', `/jobs/${offer().id}`);
    expect(screen.queryByText('Voir mes recommandations')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /alerte/i })).not.toBeInTheDocument();
    for (const link of screen.queryAllByRole('link', { name: /mot-clé/ })) expect(link.getAttribute('href')).toMatch(/^\/jobs\?/);
  });

  it('sends a candidate to the search of their space, filters kept', () => {
    renderAt(<JobBoardPage />, { route: '/jobs?keyword=java', path: '/jobs', account: loginAs(EMAIL.candidate) });
    expect(screen.getByTestId('location')).toHaveTextContent('/candidate/jobs?keyword=java');
  });
});

describe('career site (FE-COMP-17)', () => {
  const show = (slug = 'carthage-fret') => renderAt(<CareerSitePage />, { route: `/careers/${slug}`, path: '/careers/:slug' });

  it('shows the offers and the presentation of the company, in its colours', async () => {
    show();
    expect(await screen.findByRole('heading', { level: 1, name: 'Carthage Fret' })).toBeInTheDocument();
    const mine = published().filter((j) => j.companyId === fret().id);
    expect(await screen.findByText(`${mine.length} offres`)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Nos valeurs' })).toBeInTheDocument();
    expect(document.querySelector('.careers.branded')).not.toBeNull();
    expect(document.title).toContain('Offres d’emploi chez Carthage Fret');
  });

  it('searches in the offers of the company and clears the filters', async () => {
    const user = userEvent.setup();
    show();
    await user.type(await screen.findByLabelText('Recherche'), 'introuvable');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    await user.click(await screen.findByRole('button', { name: 'Effacer les filtres' }));
    expect(await screen.findByRole('link', { name: new RegExp(offer().title) })).toBeInTheDocument();
    expect(screen.getByLabelText('Recherche')).toHaveValue('');
  });

  it('says when the address is unknown', async () => {
    show('inconnue');
    expect(await screen.findByText('Site introuvable')).toBeInTheDocument();
  });

  it('lists the offers for another website, opened in a new tab', async () => {
    renderAt(<EmbeddedJobsPage />, { route: '/embed/carthage-fret', path: '/embed/:slug' });
    const link = await screen.findByRole('link', { name: new RegExp(offer().title) });
    expect(link).toHaveAttribute('href', `/jobs/${offer().id}?src=widget`);
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('gives the recruiter the links and the code, and changes the address', async () => {
    const user = userEvent.setup();
    renderAt(<CompanyProfilePage />, { route: '/recruiter/company', account: loginAs(EMAIL.recruiter) });
    const panel = within(await screen.findByRole('region', { name: 'Site carrières' }));
    expect(panel.getByLabelText('Offres sur votre propre site')).toHaveValue(widgetSnippet('carthage-fret'));
    expect(panel.getByLabelText('Flux XML pour les sites d’emploi')).toHaveValue(`${location.origin}/feeds/${fret().id}.xml`);
    const address = panel.getByLabelText('Fin de l’adresse');
    const change = async (slug: string) => {
      await user.clear(address);
      await user.type(address, slug);
      await user.click(panel.getByRole('button', { name: 'Changer l’adresse' }));
    };
    await change('é!');
    expect(await panel.findByRole('alert')).toHaveTextContent('De 3 à 40 caractères');
    await change('kerkennah-data');
    expect(await panel.findByRole('alert')).toHaveTextContent('déjà prise');
    await change('Fret-Tunis');
    await waitFor(() => expect(panel.getByLabelText('Lien à partager')).toHaveValue(`${location.origin}/careers/fret-tunis`));
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await user.click(panel.getByRole('button', { name: 'Copier : Lien à partager' }));
    expect(write).toHaveBeenCalledWith(`${location.origin}/careers/fret-tunis`);
  });
});

describe('application without an account (FE-JOB-25)', () => {
  const path = '/jobs/:jobId/apply';
  /** With the real session: the form signs the new account in. */
  const show = () =>
    render(
      <MemoryRouter initialEntries={[`/jobs/${offer().id}/apply`]}>
        <AuthProvider>
          <ToastProvider>
            <Routes>
              <Route path={path} element={<QuickApplyPage />} />
              <Route path="*" element={<LocationProbe />} />
            </Routes>
          </ToastProvider>
        </AuthProvider>
      </MemoryRouter>,
    );
  const cv = new File(['cv'], 'cv.pdf', { type: 'application/pdf' });
  const send = () => userEvent.click(screen.getByRole('button', { name: 'Envoyer ma candidature' }));

  async function fill(email = 'lina@demo.tn') {
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Prénom'), 'Lina');
    await user.type(screen.getByLabelText('Nom'), 'Gharbi');
    await user.type(screen.getByLabelText('Email'), email);
    await user.type(screen.getByLabelText('Choisissez un mot de passe'), 'motdepasse');
    await user.upload(screen.getByLabelText('CV'), cv);
  }
  const account = () => db.accounts.find((a) => a.email === 'lina@demo.tn')!;

  beforeEach(() => {
    offer().screeningQuestions = [{ id: 'q1', text: 'Parlez-vous anglais ?', type: 'YES_NO', required: true, options: [], expectedAnswer: 'YES' }];
  });

  it('checks the form before anything is created', async () => {
    show();
    await screen.findByLabelText('Prénom');
    await send();
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual([
      'Le prénom est obligatoire.', 'Le nom est obligatoire.', 'Saisissez un email valide, par exemple prenom.nom@mail.tn.',
      'Au moins 8 caractères.', 'Ajoutez votre CV.', 'Répondez à cette question.',
    ]);
    await waitFor(() => expect(screen.getByLabelText('Prénom')).toHaveFocus());
    expect(account()).toBeUndefined();
  });

  it('creates the account and the profile, and the application leaves once the email is confirmed', async () => {
    const view = show();
    await fill();
    await userEvent.selectOptions(screen.getByLabelText('Parlez-vous anglais ?'), 'YES');
    await send();
    expect(await screen.findByText('Plus qu’une étape : confirmez votre adresse')).toBeInTheDocument();
    expect(db.profiles.find((p) => p.id === account().id)).toMatchObject({ firstName: 'Lina', lastName: 'Gharbi' });
    expect(db.applications.some((a) => a.candidateId === account().id)).toBe(false);
    view.unmount();

    const waiting = renderAt(<ApplicationsPage />, { route: '/candidate/applications', account: loginAs('lina@demo.tn') });
    expect(await screen.findByText('Candidature en attente de votre confirmation')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: offer().title })).toBeInTheDocument();
    waiting.unmount();

    await authApi.verifyEmail(db.emailVerifications.find((v) => v.accountId === account().id)!.token);
    renderAt(<ApplicationsPage />, { route: '/candidate/applications', account: loginAs('lina@demo.tn') });
    await waitFor(() => expect(db.applications.filter((a) => a.candidateId === account().id)).toHaveLength(1));
    expect(db.applications.at(-1)!.screeningAnswers?.[0].answer).toBe('YES');
    expect(screen.queryByText('Candidature en attente de votre confirmation')).not.toBeInTheDocument();
  });

  it('starts again after a failure without creating the account twice', async () => {
    offer().screeningQuestions = [];
    const register = vi.spyOn(authApi, 'register');
    vi.spyOn(candidatesApi, 'uploadCv').mockRejectedValueOnce(new Error('network'));
    show();
    await fill();
    await send();
    expect(await screen.findByRole('alert')).toHaveTextContent('Une erreur est survenue');
    expect(screen.getByLabelText('Email')).toHaveAttribute('readonly');
    await send();
    expect(await screen.findByText('Plus qu’une étape : confirmez votre adresse')).toBeInTheDocument();
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('offers to log in when the address already has an account', async () => {
    offer().screeningQuestions = [];
    show();
    await fill(EMAIL.candidate);
    await send();
    expect(await screen.findByRole('link', { name: 'Se connecter pour postuler' })).toHaveAttribute(
      'href', `/login?next=${encodeURIComponent(`/jobs/${offer().id}`)}`,
    );
  });

  it('is for visitors only', async () => {
    const candidate = renderAt(<QuickApplyPage />, { route: `/jobs/${offer().id}/apply`, path, account: loginAs(EMAIL.candidate) });
    expect(await screen.findByTestId('location')).toHaveTextContent(`/candidate/jobs/${offer().id}`);
    candidate.unmount();
    renderAt(<QuickApplyPage />, { route: `/jobs/${offer().id}/apply`, path, account: loginAs(EMAIL.recruiter) });
    expect(await screen.findByText('Réservé aux candidats')).toBeInTheDocument();
  });
});
