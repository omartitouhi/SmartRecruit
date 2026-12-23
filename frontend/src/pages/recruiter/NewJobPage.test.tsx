import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAccount, makeCompany, makeJob, makeRecruiterProfile } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import { NewJobPage } from './NewJobPage';

const MISSIONS = 'Vous construisez nos services de paiement.';
const BIAS = '/ai/job-analysis/bias';
const DRAFT = '/ai/job-analysis/draft';
const template = {
  id: 'tpl-1',
  name: 'Backend type',
  createdAt: '2026-10-01T09:00:00Z',
  offer: makeJob({
    applicationDeadline: '2026-01-01',
    publishAt: '2026-01-01T09:00:00Z',
    startDate: '2026-02-01',
    contactRecruiterId: 'gone',
    screeningQuestions: [{ id: 'q-old', text: 'Permis B ?', type: 'YES_NO', options: [], required: true, expectedAnswer: 'YES' }],
  }),
};
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = () => renderAt(<NewJobPage />, { route: '/recruiter/jobs/new', account: makeAccount('RECRUITER') });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name, hidden: true }));
const created = () => sentBody(sent('post', '/jobs')[0]) as Record<string, unknown>;

function fill() {
  type('Intitulé du poste', 'Développeur Go');
  if (!screen.getByLabelText<HTMLInputElement>('Lieu').value) type('Lieu', 'Tunis');
  type('Missions', MISSIONS);
  type('Nouvelle compétence', 'Go');
  fireEvent.keyDown(screen.getByLabelText('Nouvelle compétence'), { key: 'Enter' });
}

beforeEach(() => {
  routes = {
    'get /users/companies/me': { data: makeCompany() },
    'get /jobs/templates': { data: [] },
    'post /jobs': { data: makeJob() },
    [`post ${BIAS}`]: { data: { findings: [] } },
  };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('publication outcome', () => {
  it.each([
    ['an approval', { pendingApproval: true, status: 'DRAFT' as const }, 'Offre envoyée pour validation à un propriétaire.'],
    ['a scheduled publication', { status: 'DRAFT' as const }, 'Publication programmée.'],
    ['a publication', {}, 'Offre publiée.'],
  ])('confirms %s', async (_case, job, message) => {
    routes['post /jobs'] = { data: makeJob(job) };
    show();
    await screen.findByLabelText('Intitulé du poste');
    fill();
    click('Publier l’offre');
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(await screen.findByTestId('location')).toHaveTextContent('/recruiter/jobs');
  });

  it('sends the schedule, the contact, the selection mode and the site of the offer', async () => {
    routes['get /users/companies/me'] = {
      data: makeCompany({
        members: ['recruiter-id', 'mate-id'],
        sites: [{ id: 'site-1', name: 'Siège', address: '12 rue du Lac', city: 'Tunis' }],
      }),
    };
    routes['get /users/recruiters/mate-id'] = { data: makeRecruiterProfile({ id: 'mate-id', firstName: 'Ines', lastName: 'Gharbi' }) };
    show();
    await screen.findByLabelText('Site');
    type('Site', 'site-1');
    expect(screen.getByLabelText('Lieu')).toHaveValue('12 rue du Lac, Tunis');
    expect(screen.getByLabelText('Lieu')).toHaveAttribute('readonly');
    fill();
    type('Contrat', 'CDD');
    type('Niveau', 'SENIOR');
    type('Date de début', '2099-02-01');
    type('Publier le', '2099-01-10T09:00');
    await screen.findByRole('option', { name: 'Ines Gharbi' });
    type('Contact du candidat', 'mate-id');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Recrutement anonyme' }));
    click('Publier l’offre');
    await waitFor(() => expect(sent('post', '/jobs')).toHaveLength(1));
    expect(created()).toMatchObject({
      siteId: 'site-1',
      location: '12 rue du Lac, Tunis',
      contractType: 'CDD',
      experienceLevel: 'SENIOR',
      startDate: '2099-02-01',
      publishAt: new Date('2099-01-10T09:00').toISOString(),
      contactRecruiterId: 'mate-id',
      anonymous: true,
    });
  });

  it('frees the location when no site is chosen any more, and refuses a past schedule', async () => {
    routes['get /users/companies/me'] = { data: makeCompany({ sites: [{ id: 'site-1', name: 'Siège', address: '12 rue du Lac', city: 'Tunis' }] }) };
    show();
    await screen.findByLabelText('Site');
    type('Site', 'site-1');
    type('Site', '');
    expect(screen.getByLabelText('Lieu')).not.toHaveAttribute('readonly');
    type('Publier le', '2020-01-10T09:00');
    click('Publier l’offre');
    expect(await screen.findByText('Choisissez une date et une heure à venir.')).toBeInTheDocument();
    expect(sent('post', '/jobs')).toHaveLength(0);
  });

  it('points to the subscription when the free plan is full (402)', async () => {
    routes['post /jobs'] = { status: 402, data: { message: 'Trois offres au plus.' } };
    show();
    await screen.findByLabelText('Intitulé du poste');
    fill();
    click('Publier l’offre');
    expect(await screen.findByText('Trois offres au plus.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voir l’abonnement' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publier l’offre' })).toBeEnabled());
    type('Intitulé du poste', '');
    click('Publier l’offre');
    expect(screen.getByLabelText('Intitulé du poste')).toBeInvalid();
    expect(screen.queryByText('Trois offres au plus.')).not.toBeInTheDocument();
  });

  it('retries a failed load of the company', async () => {
    routes['get /users/companies/me'] = { status: 503 };
    show();
    await screen.findByText('Service indisponible');
    routes['get /users/companies/me'] = { data: makeCompany() };
    click('Réessayer');
    expect(await screen.findByLabelText('Intitulé du poste')).toBeInTheDocument();
  });
});

describe('offer templates (FE-JOB-15)', () => {
  it('starts from a template without its dates, contact and question ids', async () => {
    routes['get /jobs/templates'] = { data: [template] };
    show();
    await screen.findByLabelText('Partir d’un modèle');
    type('Partir d’un modèle', 'tpl-1');
    expect(screen.getByLabelText('Intitulé du poste')).toHaveValue('Développeur backend');
    expect(screen.getByLabelText('Date limite de candidature')).toHaveValue('');
    expect(screen.getByLabelText('Publier le')).toHaveValue('');
    click('Publier l’offre');
    await waitFor(() => expect(sent('post', '/jobs')).toHaveLength(1));
    expect(created()).toMatchObject({
      startDate: null,
      publishAt: null,
      contactRecruiterId: null,
      screeningQuestions: [{ text: 'Permis B ?', type: 'YES_NO', options: [], required: true, expectedAnswer: 'YES' }],
    });
    expect(created().screeningQuestions).not.toEqual([expect.objectContaining({ id: expect.anything() })]);
  });

  it('deletes a template after confirmation, or says why it stays', async () => {
    routes['get /jobs/templates'] = { data: [template] };
    routes['delete /jobs/templates/tpl-1'] = { status: 403 };
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    show();
    await screen.findByLabelText('Partir d’un modèle');
    type('Partir d’un modèle', 'tpl-1');
    click('Supprimer ce modèle');
    expect(sent('delete', '/jobs/templates/tpl-1')).toHaveLength(0);
    click('Supprimer ce modèle');
    expect(await screen.findByText('Vous n’avez pas accès à cette ressource.')).toBeInTheDocument();
    routes['delete /jobs/templates/tpl-1'] = {};
    click('Supprimer ce modèle');
    await waitFor(() => expect(screen.queryByLabelText('Partir d’un modèle')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Intitulé du poste')).toHaveValue('');
  });
});

describe('writing assistant (FE-JOB-07, FE-JOB-10)', () => {
  it('needs a title and skills to write a draft, and never replaces a text without asking', async () => {
    routes[`post ${DRAFT}`] = { data: { missions: 'Missions proposées.', profile: 'Profil proposé.', skills: [], engine: 'llm' } };
    show();
    await screen.findByLabelText('Intitulé du poste');
    click('Générer la description');
    expect(screen.getByText('Indiquez d’abord l’intitulé du poste.')).toBeInTheDocument();
    expect(screen.getByText('Ajoutez d’abord les compétences demandées.')).toBeInTheDocument();

    fill();
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    click('Générer la description');
    expect(sent('post', DRAFT)).toHaveLength(0);
    expect(screen.getByLabelText('Missions')).toHaveValue(MISSIONS);
    click('Générer la description');
    await waitFor(() => expect(screen.getByLabelText('Missions')).toHaveValue('Missions proposées.'));
    expect(screen.getByLabelText('Profil recherché')).toHaveValue('Profil proposé.');
    expect(sentBody(sent('post', DRAFT)[0])).toEqual({
      title: 'Développeur Go', experienceLevel: 'INTERMEDIATE', contractType: 'CDI', location: 'Tunis', skills: ['Go'],
    });
  });

  it('shows why the assistant did not answer', async () => {
    routes[`post ${DRAFT}`] = { status: 503, data: { message: 'Assistant indisponible.' } };
    routes[`post ${BIAS}`] = { status: 503, data: { message: 'Analyse indisponible.' } };
    show();
    await screen.findByLabelText('Intitulé du poste');
    fill();
    type('Missions', '');
    type('Lieu', '');
    click('Générer la description');
    expect(await screen.findByText('Assistant indisponible.')).toBeInTheDocument();
    expect(window.confirm).not.toHaveBeenCalled();
    expect(sentBody(sent('post', DRAFT)[0])).toMatchObject({ location: null });
    click('Vérifier l’offre');
    expect(await screen.findByText('Analyse indisponible.')).toBeInTheDocument();
  });

  it('checks each written text on demand', async () => {
    show();
    await screen.findByLabelText('Intitulé du poste');
    fill();
    click('Vérifier l’offre');
    expect(await screen.findByText('Aucune formulation à risque trouvée.')).toBeInTheDocument();
    expect(sent('post', BIAS).map(sentBody)).toEqual([{ text: 'Développeur Go' }, { text: MISSIONS }]);
  });

  it('shows risky wordings once, then lets the recruiter publish anyway', async () => {
    calls = mockHttp((c) => {
      if (c.url !== BIAS) return routes[`${c.method} ${c.url}`] ?? { status: 404 };
      const { text } = sentBody(c) as { text: string };
      return { data: { findings: text.startsWith('Jeune') ? [{ category: 'AGE', excerpt: 'Jeune', start: 0, end: 5, suggestion: 'Décrivez l’expérience attendue.' }] : [] } };
    });
    show();
    await screen.findByLabelText('Intitulé du poste');
    fill();
    type('Ce que nous offrons', 'Jeune équipe dynamique.');
    click('Publier l’offre');
    const again = await screen.findByRole('button', { name: 'Publier l’offre quand même' });
    expect(within(screen.getByText('Formulations à revoir').closest('.alert') as HTMLElement).getByText('Jeune')).toBeInTheDocument();
    expect(sent('post', '/jobs')).toHaveLength(0);
    fireEvent.click(again);
    await waitFor(() => expect(sent('post', '/jobs')).toHaveLength(1));
    expect(created()).toMatchObject({ offer: 'Jeune équipe dynamique.' });
  });

  it('publishes when the analysis does not answer', async () => {
    routes[`post ${BIAS}`] = { status: 503 };
    show();
    await screen.findByLabelText('Intitulé du poste');
    fill();
    click('Publier l’offre');
    expect(await screen.findByText('Offre publiée.')).toBeInTheDocument();
  });
});

describe('screening questions (BE-JOB-09)', () => {
  it('sends a yes/no, a choice and a free question', async () => {
    show();
    await screen.findByLabelText('Intitulé du poste');
    fill();
    for (let i = 0; i < 5; i++) click('Ajouter une question');
    expect(screen.queryByRole('button', { name: 'Ajouter une question', hidden: true })).not.toBeInTheDocument();
    click('Retirer la question 5');
    click('Retirer la question 4');
    const question = (n: number) => within(screen.getByRole('group', { name: `Question ${n}`, hidden: true }));
    const answer = (n: number, label: string, value: string) => fireEvent.change(question(n).getByLabelText(label), { target: { value } });

    answer(1, 'Question', 'Avez-vous le permis B ?');
    answer(1, 'Réponse attendue', 'YES');
    answer(2, 'Question', 'Votre ville ?');
    answer(2, 'Type de réponse', 'CHOICE');
    answer(3, 'Type de réponse', 'TEXT');
    expect(question(3).queryByLabelText('Réponse attendue')).not.toBeInTheDocument();
    fireEvent.click(question(3).getByLabelText('Réponse obligatoire'));
    click('Publier l’offre');
    expect(await screen.findByText('Proposez au moins deux réponses.')).toBeInTheDocument();
    expect(screen.getByText('Écrivez la question ou retirez-la.')).toBeInTheDocument();
    expect(sent('post', '/jobs')).toHaveLength(0);

    answer(3, 'Question', 'Pourquoi nous ?');
    const options = question(2).getByLabelText('Réponses proposées');
    fireEvent.change(options, { target: { value: 'Tunis, Sfax, Sousse' } });
    fireEvent.keyDown(options, { key: 'Enter' });
    answer(2, 'Réponse attendue', 'Sfax');
    // Removing another choice keeps the expected answer; removing it clears it.
    fireEvent.click(question(2).getByRole('button', { name: 'Retirer Sousse', hidden: true }));
    expect(question(2).getByLabelText('Réponse attendue')).toHaveValue('Sfax');
    click('Publier l’offre');
    await waitFor(() => expect(sent('post', '/jobs')).toHaveLength(1));
    expect(created().screeningQuestions).toEqual([
      { text: 'Avez-vous le permis B ?', type: 'YES_NO', options: [], required: true, expectedAnswer: 'YES' },
      { text: 'Votre ville ?', type: 'CHOICE', options: ['Tunis', 'Sfax'], required: true, expectedAnswer: 'Sfax' },
      { text: 'Pourquoi nous ?', type: 'TEXT', options: [], required: false, expectedAnswer: null },
    ]);
  });

  it('clears an expected answer that is no longer proposed, and shows the server error of the list', async () => {
    routes['get /jobs/templates'] = {
      data: [{ ...template, offer: makeJob({ screeningQuestions: [{ id: 'q', text: 'Ville ?', type: 'CHOICE', options: ['Tunis', 'Sfax'], required: true, expectedAnswer: 'Sfax' }] }) }],
    };
    routes['post /jobs'] = { status: 400, data: { message: 'Requête invalide.', fieldErrors: { screeningQuestions: 'Cinq questions au plus.' } } };
    show();
    await screen.findByLabelText('Partir d’un modèle');
    type('Partir d’un modèle', 'tpl-1');
    fireEvent.click(screen.getByRole('button', { name: 'Retirer Sfax', hidden: true }));
    expect(screen.getByLabelText('Réponse attendue')).toHaveValue('');
    const options = screen.getByLabelText('Réponses proposées');
    fireEvent.change(options, { target: { value: 'Sousse' } });
    fireEvent.keyDown(options, { key: 'Enter' });
    type('Réponse attendue', 'Tunis');
    type('Réponse attendue', '');
    click('Publier l’offre');
    expect(await screen.findByText('Cinq questions au plus.')).toBeInTheDocument();
    expect(screen.getByText('Requête invalide.')).toBeInTheDocument();
  });
});
