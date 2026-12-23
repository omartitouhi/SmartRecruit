import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { candidatesApi } from '../../api/candidates';
import { HttpError } from '../../lib/errors';
import { makeAccount, makeProfile } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import { CandidateProfilePage } from './CandidateProfilePage';

vi.mock('../../api/candidates', async (original) => ({
  ...(await original<typeof import('../../api/candidates')>()),
  candidatesApi: {
    getMyProfile: vi.fn(),
    saveMyProfile: vi.fn(),
    savePreferences: vi.fn(),
    saveVisibility: vi.fn(),
    uploadPhoto: vi.fn(),
    deletePhoto: vi.fn(),
    getPhoto: vi.fn(),
    uploadCv: vi.fn(),
    cvSuggestions: vi.fn(),
    downloadCv: vi.fn(),
    deleteMyAccount: vi.fn(),
    exportMyData: vi.fn(),
    getCandidate: vi.fn(),
  },
}));

const api = vi.mocked(candidatesApi);
const account = makeAccount('CANDIDATE', { id: 'candidate-id' });
const show = () => renderAt(<CandidateProfilePage />, { route: '/candidate/profile', account });

beforeEach(() => {
  vi.resetAllMocks();
  api.cvSuggestions.mockRejectedValue(new HttpError(404));
  // jsdom has no object URLs: the upload preview needs them.
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});

describe('profile creation and edition', () => {
  it('invites a new candidate to create the profile and keeps the CV upload disabled until then', async () => {
    api.getMyProfile.mockRejectedValue(new HttpError(404));
    show();
    expect(await screen.findByText('Profil à créer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Créer mon profil' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Déposer mon CV/)).toBeDisabled();
  });

  it('pre-fills the form with the saved profile and confirms a save with a toast', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(makeProfile({ phone: '+216 22 418 730' }));
    api.saveMyProfile.mockImplementation(async (request) => makeProfile({ ...request }));
    show();

    expect(await screen.findByLabelText(/Prénom/)).toHaveValue('Amira');
    expect(screen.getByLabelText(/Nom$/)).toHaveValue('Trabelsi');
    expect(screen.getByLabelText(/Téléphone/)).toHaveValue('+216 22 418 730');

    await user.clear(screen.getByLabelText(/Ville/));
    await user.type(screen.getByLabelText(/Ville/), 'Sfax');
    await user.click(screen.getByRole('button', { name: 'Enregistrer le profil' }));

    await waitFor(() => expect(api.saveMyProfile).toHaveBeenCalledTimes(1));
    expect(api.saveMyProfile).toHaveBeenCalledWith(expect.objectContaining({ firstName: 'Amira', location: 'Sfax' }));
    expect(await screen.findByText('Profil enregistré.')).toBeInTheDocument();
  });

  it('shows the server field errors under the right field', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(makeProfile());
    api.saveMyProfile.mockRejectedValue(new HttpError(400, 'Requête invalide', { email: 'Email déjà utilisé' }));
    show();
    await user.click(await screen.findByRole('button', { name: 'Enregistrer le profil' }));
    expect(await screen.findByText('Email déjà utilisé')).toBeInTheDocument();
  });
});

describe('multi-step form and local draft', () => {
  it('moves through the three steps and blocks Suivant on an invalid step', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(makeProfile({ firstName: '' }));
    show();
    await screen.findByLabelText(/Prénom/);

    await user.click(screen.getByRole('button', { name: 'Suivant' }));
    expect(screen.getByText('Le prénom est obligatoire.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Informations/ })).toHaveAttribute('aria-current', 'step');

    await user.type(screen.getByLabelText(/Prénom/), 'Amira');
    await user.click(screen.getByRole('button', { name: 'Suivant' }));
    expect(screen.getByRole('heading', { name: 'Expériences' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Prénom/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Suivant' }));
    expect(screen.getByRole('heading', { name: 'Compétences et langues' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suivant' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Précédent' }));
    expect(screen.getByRole('heading', { name: 'Expériences' })).toBeInTheDocument();
  });

  it('keeps the draft across a reload and offers to discard it', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(makeProfile());
    const first = show();
    await user.clear(await screen.findByLabelText(/Ville/));
    await user.type(screen.getByLabelText(/Ville/), 'Bizerte');
    await user.click(screen.getByRole('button', { name: /Compétences/ }));
    first.unmount();

    show();
    expect(await screen.findByText('Brouillon restauré')).toBeInTheDocument();
    // The step is restored too.
    expect(screen.getByRole('heading', { name: 'Compétences et langues' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Informations/ }));
    expect(screen.getByLabelText(/Ville/)).toHaveValue('Bizerte');

    await user.click(screen.getByRole('button', { name: 'Repartir du profil enregistré' }));
    expect(screen.queryByText('Brouillon restauré')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Ville/)).toHaveValue('Tunis');
  });

  it('clears the draft once the profile is saved', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(makeProfile());
    api.saveMyProfile.mockImplementation(async (request) => makeProfile({ ...request }));
    show();
    await user.type(await screen.findByLabelText(/Ville/), 'x');
    expect(localStorage.getItem('smartrecruit_profile_draft:candidate-id')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Enregistrer le profil' }));
    await screen.findByText('Profil enregistré.');
    expect(localStorage.getItem('smartrecruit_profile_draft:candidate-id')).toBeNull();
  });

  it('jumps to the faulty step when saving fails validation', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(
      makeProfile({ experiences: [{ title: '', company: 'X', startDate: '2022-01', endDate: null, description: '' }] }),
    );
    show();
    await user.click(await screen.findByRole('button', { name: /Compétences/ }));
    await user.click(screen.getByRole('button', { name: 'Enregistrer le profil' }));
    expect(await screen.findByText('L’intitulé est obligatoire.')).toBeInTheDocument();
    expect(api.saveMyProfile).not.toHaveBeenCalled();
  });
});

describe('CV analysis states', () => {
  it('says nothing about analysis when there is no CV', async () => {
    api.getMyProfile.mockResolvedValue(makeProfile());
    show();
    await screen.findByLabelText(/Prénom/);
    expect(screen.queryByText(/Analyse en cours/)).not.toBeInTheDocument();
    expect(screen.queryByText('CV analysé')).not.toBeInTheDocument();
  });

  it('shows PENDING as "Analyse en cours" while polling', async () => {
    api.getMyProfile.mockResolvedValue(makeProfile({ cvUrl: '/cv', cvAnalysisStatus: 'PENDING' }));
    show();
    expect(await screen.findByText('Analyse en cours')).toBeInTheDocument();
  });

  it('stops saying "en cours" and explains a FAILED analysis', async () => {
    api.getMyProfile.mockResolvedValue(makeProfile({ cvUrl: '/cv', cvAnalysisStatus: 'FAILED' }));
    show();
    expect(await screen.findByText('L’analyse du CV a échoué')).toBeInTheDocument();
    expect(screen.queryByText('Analyse en cours')).not.toBeInTheDocument();
    expect(api.cvSuggestions).not.toHaveBeenCalled();
  });

  it('confirms a DONE analysis even when cvParsedAt is the only trace', async () => {
    api.getMyProfile.mockResolvedValue(
      makeProfile({ cvUrl: '/cv', cvAnalysisStatus: 'DONE', cvParsedAt: '2026-10-05T09:00:00Z' }),
    );
    show();
    expect(await screen.findByText('CV analysé')).toBeInTheDocument();
  });

  it('switches from PENDING to DONE when the polled profile settles', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getMyProfile.mockResolvedValueOnce(makeProfile({ cvUrl: '/cv', cvAnalysisStatus: 'PENDING' }));
    api.getMyProfile.mockResolvedValue(
      makeProfile({ cvUrl: '/cv', cvAnalysisStatus: 'DONE', cvParsedAt: '2026-10-05T09:00:00Z' }),
    );
    show();
    expect(await screen.findByText('Analyse en cours')).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(3100);
    expect(await screen.findByText('CV analysé')).toBeInTheDocument();
    vi.useRealTimers();
  });

  it('stops polling after a while and offers a manual check', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getMyProfile.mockResolvedValue(makeProfile({ cvUrl: '/cv', cvAnalysisStatus: 'PENDING' }));
    show();
    await screen.findByText('Analyse en cours');
    await vi.advanceTimersByTimeAsync(3000 * 40 + 100);
    expect(await screen.findByText('L’analyse prend plus de temps que prévu')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vérifier maintenant' })).toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe('CV upload', () => {
  const profile = makeProfile();

  it('rejects a non-PDF and a file over 5 Mo without calling the API', async () => {
    const user = userEvent.setup({ applyAccept: false });
    api.getMyProfile.mockResolvedValue(profile);
    show();
    const input = await screen.findByLabelText(/Déposer mon CV/);

    await user.upload(input, new File(['x'], 'cv.docx', { type: 'application/msword' }));
    expect(await screen.findByText('Formats acceptés : PDF, Word (.docx), PNG et JPG.')).toBeInTheDocument();

    await user.upload(input, new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText('Le CV ne doit pas dépasser 5 Mo.')).toBeInTheDocument();
    expect(api.uploadCv).not.toHaveBeenCalled();
  });

  it('shows a preview and a progress bar while the PDF is sent, then the analysis starts', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(profile);
    let finish: (p: ReturnType<typeof makeProfile>) => void = () => undefined;
    api.uploadCv.mockImplementation((_file, onProgress) => {
      onProgress?.(40);
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    show();
    await user.upload(await screen.findByLabelText(/Déposer mon CV/), new File(['%PDF'], 'mon-cv.pdf', { type: 'application/pdf' }));

    expect(await screen.findByText('mon-cv.pdf')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Envoi du CV' })).toHaveAttribute('value', '40');
    expect(screen.getByTitle('Aperçu de mon-cv.pdf')).toBeInTheDocument();

    finish(makeProfile({ cvUrl: '/cv', cvAnalysisStatus: 'PENDING' }));
    expect(await screen.findByText('Analyse en cours')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('shows the API error and drops the preview when the upload fails', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(profile);
    api.uploadCv.mockRejectedValue(new HttpError(413));
    show();
    await user.upload(await screen.findByLabelText(/Déposer mon CV/), new File(['%PDF'], 'cv.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText('Le fichier est trop volumineux.')).toBeInTheDocument();
    expect(screen.queryByTitle('Aperçu de cv.pdf')).not.toBeInTheDocument();
  });
});

describe('validation of the data extracted from the CV', () => {
  const analysed = makeProfile({
    cvUrl: '/cv',
    cvAnalysisStatus: 'DONE',
    cvParsedAt: '2026-10-05T09:00:00Z',
    skills: [{ name: 'Java', level: null, years: null }],
    languages: [{ language: 'Français', level: null }],
  });
  const extracted = {
    skills: ['Java', 'Kubernetes', 'GraphQL'],
    languages: ['Français', 'Allemand'],
    experiences: [{ title: 'Stagiaire DevOps', company: 'Byrsa Lab', startDate: '2020-06', endDate: '2020-09', description: '' }],
    education: [{ degree: 'Master', institution: 'ESPRIT', year: 2021 }],
  };

  beforeEach(() => {
    api.getMyProfile.mockResolvedValue(analysed);
    api.cvSuggestions.mockResolvedValue(extracted);
  });

  it('proposes only what the profile does not contain yet', async () => {
    show();
    const panel = await screen.findByRole('region', { name: 'Données extraites de votre CV' });
    expect(within(panel).getByLabelText('Kubernetes')).toBeChecked();
    expect(within(panel).getByLabelText('GraphQL')).toBeChecked();
    expect(within(panel).getByLabelText('Allemand')).toBeChecked();
    expect(within(panel).queryByLabelText('Java')).not.toBeInTheDocument();
    expect(within(panel).queryByLabelText('Français')).not.toBeInTheDocument();
    expect(within(panel).getByText('Stagiaire DevOps')).toBeInTheDocument();
  });

  it('applies the ticked parts through the profile endpoint and ignores the unticked ones', async () => {
    const user = userEvent.setup();
    api.saveMyProfile.mockImplementation(async (request) => ({ ...analysed, ...request }));
    show();
    const panel = await screen.findByRole('region', { name: 'Données extraites de votre CV' });
    await user.click(within(panel).getByLabelText('GraphQL'));
    await user.click(within(panel).getByLabelText('Allemand'));
    await user.click(within(panel).getByRole('button', { name: /Appliquer 3 éléments et enregistrer/ }));

    await waitFor(() => expect(api.saveMyProfile).toHaveBeenCalledTimes(1));
    const sent = api.saveMyProfile.mock.calls[0][0];
    // Skills read from the CV arrive without a level: « à confirmer » (BE-USER-10).
    expect(sent.skills).toEqual([
      { name: 'Java', level: null, years: null },
      { name: 'Kubernetes', level: null, years: null },
    ]);
    expect(sent.languages).toEqual([{ language: 'Français', level: null }]);
    expect(sent.experiences).toHaveLength(1);
    expect(sent.education).toHaveLength(1);
    expect(await screen.findByText('Données du CV ajoutées à votre profil.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Données extraites de votre CV' })).not.toBeInTheDocument());
  });

  it('lets the candidate ignore everything, and remembers it for this analysis', async () => {
    const user = userEvent.setup();
    const first = show();
    await user.click(await screen.findByRole('button', { name: 'Tout ignorer' }));
    expect(screen.queryByRole('region', { name: 'Données extraites de votre CV' })).not.toBeInTheDocument();
    expect(api.saveMyProfile).not.toHaveBeenCalled();
    first.unmount();

    show();
    await screen.findByLabelText(/Prénom/);
    expect(screen.queryByRole('region', { name: 'Données extraites de votre CV' })).not.toBeInTheDocument();
  });

  it('disables Appliquer when nothing is ticked', async () => {
    const user = userEvent.setup();
    api.cvSuggestions.mockResolvedValue({ ...extracted, experiences: [], education: [], languages: [], skills: ['Kubernetes'] });
    show();
    const panel = await screen.findByRole('region', { name: 'Données extraites de votre CV' });
    await user.click(within(panel).getByLabelText('Kubernetes'));
    expect(within(panel).getByRole('button', { name: /Appliquer la sélection/ })).toBeDisabled();
  });

  it('shows nothing when the profile already has everything', async () => {
    api.cvSuggestions.mockResolvedValue({ skills: ['Java'], languages: ['Français'], experiences: [], education: [] });
    show();
    await screen.findByLabelText(/Prénom/);
    await waitFor(() => expect(api.cvSuggestions).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: 'Données extraites de votre CV' })).not.toBeInTheDocument();
  });

  it('offers a retry when the AI service is unavailable (503)', async () => {
    const user = userEvent.setup();
    api.cvSuggestions.mockRejectedValueOnce(new HttpError(503));
    show();
    const alert = (await screen.findByText('Service indisponible')).closest<HTMLElement>('.alert')!;
    await user.click(within(alert).getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByRole('region', { name: 'Données extraites de votre CV' })).toBeInTheDocument();
  });
});

describe('what the candidate is looking for (FE-USER-12)', () => {
  const prefsPanel = async () => (await screen.findByRole('heading', { name: 'Ce que je recherche' })).closest('form') as HTMLElement;

  it('is only offered once the profile exists', async () => {
    api.getMyProfile.mockRejectedValue(new HttpError(404));
    show();
    await screen.findByText('Profil à créer');
    expect(screen.queryByRole('heading', { name: 'Ce que je recherche' })).not.toBeInTheDocument();
  });

  it('pre-fills the saved preferences and sends the whole set on save', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(
      makeProfile({
        preferences: {
          targetTitles: ['Développeuse backend'],
          contractTypes: ['CDI'],
          expectedSalary: 3000,
          remote: ['HYBRID'],
          locations: ['Tunis'],
          willingToRelocate: false,
          availability: 'OPEN',
          availableFrom: null,
          noticePeriodWeeks: 4,
        },
      }),
    );
    api.savePreferences.mockImplementation(async (preferences) => makeProfile({ preferences }));
    show();
    const panel = await prefsPanel();

    expect(within(panel).getByRole('radio', { name: /À l’écoute/ })).toBeChecked();
    expect(within(panel).getByRole('checkbox', { name: 'CDI' })).toBeChecked();
    expect(within(panel).getByLabelText(/Salaire mensuel/)).toHaveValue(3000);
    expect(within(panel).getByText('Développeuse backend')).toBeInTheDocument();

    await user.click(within(panel).getByRole('radio', { name: /Disponible/ }));
    await user.click(within(panel).getByRole('checkbox', { name: 'Freelance' }));
    await user.click(within(panel).getByRole('checkbox', { name: 'Télétravail' }));
    await user.click(within(panel).getByRole('checkbox', { name: /déménager/ }));
    await user.type(within(panel).getByLabelText('Postes recherchés'), 'Tech lead{Enter}');
    await user.clear(within(panel).getByLabelText(/Préavis/));
    await user.click(within(panel).getByRole('button', { name: 'Enregistrer mes préférences' }));

    await waitFor(() => expect(api.savePreferences).toHaveBeenCalledTimes(1));
    expect(api.savePreferences).toHaveBeenCalledWith({
      targetTitles: ['Développeuse backend', 'Tech lead'],
      contractTypes: ['CDI', 'FREELANCE'],
      expectedSalary: 3000,
      remote: ['HYBRID', 'REMOTE'],
      locations: ['Tunis'],
      willingToRelocate: true,
      availability: 'ACTIVE',
      availableFrom: null,
      noticePeriodWeeks: null,
    });
    expect(await screen.findByText('Préférences enregistrées.')).toBeInTheDocument();
  });

  it('checks the numbers before sending and shows server errors', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(makeProfile());
    api.savePreferences.mockRejectedValue(new HttpError(400, 'Requête invalide', { targetTitles: '10 intitulés de poste maximum' }));
    show();
    const panel = await prefsPanel();

    await user.type(within(panel).getByLabelText(/Préavis/), '60');
    await user.click(within(panel).getByRole('button', { name: 'Enregistrer mes préférences' }));
    expect(await within(panel).findByText('Un nombre de semaines entre 0 et 52.')).toBeInTheDocument();
    expect(api.savePreferences).not.toHaveBeenCalled();

    await user.clear(within(panel).getByLabelText(/Préavis/));
    await user.click(within(panel).getByRole('button', { name: 'Enregistrer mes préférences' }));
    expect(await within(panel).findByText('10 intitulés de poste maximum')).toBeInTheDocument();
  });
});

describe('skill levels and languages (FE-USER-09, FE-USER-10)', () => {
  async function openSkillsStep(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByLabelText(/Prénom/);
    await user.click(screen.getByRole('button', { name: 'Suivant' }));
    await user.click(screen.getByRole('button', { name: 'Suivant' }));
    expect(screen.getByRole('heading', { name: 'Compétences et langues' })).toBeInTheDocument();
  }

  it('sets a level and years per skill, a CEFR level per language, and sends them', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(makeProfile());
    api.saveMyProfile.mockImplementation(async (request) => makeProfile({ ...request }));
    show();
    await openSkillsStep(user);

    // A skill saved before the levels reads « à confirmer », with an empty gauge.
    expect(screen.getByLabelText('Niveau de Java')).toHaveValue('');
    expect(screen.getByRole('meter', { name: 'Niveau à confirmer' })).toHaveAttribute('aria-valuenow', '0');

    await user.selectOptions(screen.getByLabelText('Niveau de Java'), 'ADVANCED');
    await user.type(screen.getByLabelText('Années de pratique de Java'), '4');
    expect(screen.getByRole('meter', { name: 'Niveau avancé' })).toHaveAttribute('aria-valuenow', '3');

    await user.selectOptions(screen.getByLabelText('Niveau de la nouvelle compétence'), 'EXPERT');
    await user.type(screen.getByLabelText('Nouvelle compétence'), 'Docker{Enter}');
    await user.selectOptions(screen.getByLabelText('Niveau de Français'), 'NATIVE');
    await user.selectOptions(screen.getByLabelText('Niveau de la nouvelle langue'), 'B2');
    await user.type(screen.getByLabelText('Nouvelle langue'), 'Anglais{Enter}');
    await user.click(screen.getByRole('button', { name: 'Retirer Docker' }));
    await user.type(screen.getByLabelText('Nouvelle compétence'), 'Kafka,');

    await user.click(screen.getByRole('button', { name: 'Enregistrer le profil' }));
    await waitFor(() => expect(api.saveMyProfile).toHaveBeenCalledTimes(1));
    const sent = api.saveMyProfile.mock.calls[0][0];
    expect(sent.skills).toEqual([
      { name: 'Java', level: 'ADVANCED', years: 4 },
      { name: 'Kafka', level: 'EXPERT', years: null },
    ]);
    expect(sent.languages).toEqual([
      { language: 'Français', level: 'NATIVE' },
      { language: 'Anglais', level: 'B2' },
    ]);
  });

  it('shows the server error of a list element under the list', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(makeProfile());
    api.saveMyProfile.mockRejectedValue(
      new HttpError(400, 'Requête invalide', { 'languages[0].level': 'Niveau inconnu : A1, A2, B1, B2, C1, C2 ou NATIVE' }),
    );
    show();
    await openSkillsStep(user);
    await user.click(screen.getByRole('button', { name: 'Enregistrer le profil' }));
    expect(await screen.findByText('Niveau inconnu : A1, A2, B1, B2, C1, C2 ou NATIVE')).toBeInTheDocument();
  });
});

describe('rich profile (FE-USER-08, 11, 13, 15)', () => {
  const at = (route: string) => renderAt(<CandidateProfilePage />, { route, account });

  it('crops a photo before sending it, then can remove it', async () => {
    const user = userEvent.setup();
    const context = { fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: '' };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['x'], { type: 'image/jpeg' })));
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1000, height: 600, close: vi.fn() })));
    api.getMyProfile.mockResolvedValue(makeProfile());
    api.uploadPhoto.mockResolvedValue(makeProfile({ photoUrl: '/api/v1/users/candidates/candidate-id/photo?v=1' }));
    api.getPhoto.mockResolvedValue(new Blob(['x']));
    show();

    await user.upload(await screen.findByLabelText('Photo'), new File(['x'], 'moi.png', { type: 'image/png' }));
    const canvas = await screen.findByRole('img', { name: /Recadrage/ });
    // The largest centred square, then one step to the right (600 / 20).
    expect(context.drawImage.mock.lastCall?.slice(1, 5)).toEqual([200, 0, 600, 600]);
    canvas.focus();
    await user.keyboard('{ArrowRight}');
    expect(context.drawImage.mock.lastCall?.slice(1, 5)).toEqual([230, 0, 600, 600]);
    fireEvent.change(screen.getByLabelText('Zoom'), { target: { value: '2' } });
    expect(context.drawImage.mock.lastCall?.slice(3, 5)).toEqual([300, 300]);
    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0 });
    fireEvent.pointerMove(canvas, { clientX: -5000, clientY: 0 });
    fireEvent.pointerUp(canvas);

    await user.click(screen.getByRole('button', { name: 'Enregistrer la photo' }));
    expect(await screen.findByText('Photo enregistrée.')).toBeInTheDocument();
    expect(api.uploadPhoto.mock.calls[0][0].type).toBe('image/jpeg');
    await user.click(await screen.findByRole('button', { name: 'Retirer la photo' }));
    await waitFor(() => expect(api.deletePhoto).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retirer la photo' })).not.toBeInTheDocument());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('refuses another format and an unreadable image', async () => {
    const user = userEvent.setup({ applyAccept: false });
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('bad')));
    api.getMyProfile.mockResolvedValue(makeProfile());
    show();
    const input = await screen.findByLabelText('Photo');
    await user.upload(input, new File(['x'], 'a.gif', { type: 'image/gif' }));
    expect(screen.getByText('Choisissez une photo JPG ou PNG.').closest('[role=alert]')).toBeInTheDocument();
    await user.upload(input, new File(['x'], 'a.png', { type: 'image/png' }));
    expect(await screen.findByText(/Cette image est illisible/)).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('adds, checks and removes a certification', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(makeProfile());
    api.saveMyProfile.mockImplementation(async (request) => makeProfile({ ...request }));
    at('/candidate/profile?step=2');
    await user.click(await screen.findByRole('button', { name: 'Ajouter une certification' }));
    await user.type(screen.getByLabelText('Nom de la certification'), 'CKA');
    await user.type(screen.getByLabelText('Organisme'), 'CNCF');
    fireEvent.change(screen.getByLabelText('Obtenue le'), { target: { value: '2020-02-01' } });
    fireEvent.change(screen.getByLabelText(/Expire le/), { target: { value: '2019-02-01' } });
    await user.type(screen.getByLabelText(/Lien de vérification/), 'http://cncf.io');
    await user.click(screen.getByRole('button', { name: 'Enregistrer le profil' }));
    expect(screen.getByText('Le lien doit commencer par https://.')).toBeInTheDocument();
    expect(screen.getByText('L’expiration précède l’obtention.')).toBeInTheDocument();
    expect(api.saveMyProfile).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Expire le/), { target: { value: '2023-02-01' } });
    await user.clear(screen.getByLabelText(/Lien de vérification/));
    await user.type(screen.getByLabelText(/Lien de vérification/), 'https://cncf.io/v');
    await user.click(screen.getByRole('button', { name: 'Enregistrer le profil' }));
    await waitFor(() =>
      expect(api.saveMyProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          certifications: [{ name: 'CKA', issuer: 'CNCF', issuedAt: '2020-02-01', expiresAt: '2023-02-01', credentialUrl: 'https://cncf.io/v' }],
        }),
      ),
    );
    expect(await screen.findByText('Expirée')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /nouvel onglet/ })).toHaveAttribute('target', '_blank');
    await user.click(screen.getByRole('button', { name: 'Retirer cette certification' }));
    expect(screen.queryByLabelText('Organisme')).not.toBeInTheDocument();
  });

  it('suggests soft skills while typing and accepts a free one', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(makeProfile());
    api.saveMyProfile.mockImplementation(async (request) => makeProfile({ ...request }));
    at('/candidate/profile?step=3');
    const input = await screen.findByLabelText('Soft skills');
    await user.type(input, 'ecou');
    await user.click(screen.getByRole('button', { name: 'Écoute' }));
    await user.type(input, 'Humour{Enter}');
    await user.click(screen.getByRole('button', { name: 'Enregistrer le profil' }));
    await waitFor(() => expect(api.saveMyProfile).toHaveBeenCalledWith(expect.objectContaining({ softSkills: ['Écoute', 'Humour'] })));
  });

  it('previews what a recruiter sees before saving the visibility', async () => {
    const user = userEvent.setup();
    const profile = makeProfile({ phone: '+216 22 418 730', headline: 'Dev backend' });
    api.getMyProfile.mockResolvedValue(profile);
    api.saveVisibility.mockRejectedValueOnce(new HttpError(503)).mockImplementation(async (visibility) => ({ ...profile, visibility }));
    show();
    const preview = within(await screen.findByRole('region', { name: 'Aperçu vu par un recruteur' }));
    expect(preview.getByText('+216 22 418 730')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Enregistrer la visibilité' });
    expect(save).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: 'Montrer mon téléphone' }));
    expect(preview.queryByText('+216 22 418 730')).not.toBeInTheDocument();
    expect(preview.getByText('amira@demo.tn')).toBeInTheDocument();
    await user.click(save);
    expect(await screen.findByText('Ce service est momentanément indisponible.')).toBeInTheDocument();
    await user.click(save);
    expect(api.saveVisibility).toHaveBeenLastCalledWith({ phone: false, location: true, expectedSalary: true, searchable: false });
    expect(await screen.findByText('Visibilité enregistrée.')).toBeInTheDocument();
    expect(save).toBeDisabled();
  });

  it('stays out of the talent search until the candidate accepts, and explains what it means', async () => {
    const user = userEvent.setup();
    const profile = makeProfile();
    api.getMyProfile.mockResolvedValue(profile);
    api.saveVisibility.mockImplementation(async (visibility) => ({ ...profile, visibility }));
    show();
    const optIn = await screen.findByRole('checkbox', { name: 'Profil visible par les recruteurs' });
    expect(optIn).not.toBeChecked();
    expect(optIn).toHaveAccessibleDescription(/sans que vous ayez postulé/);
    await user.click(optIn);
    await user.click(screen.getByRole('button', { name: 'Enregistrer la visibilité' }));
    expect(api.saveVisibility).toHaveBeenCalledWith({ phone: true, location: true, expectedSalary: true, searchable: true });
  });

  it('opens a draft saved before the new fields existed', async () => {
    const { firstName, lastName, email } = makeProfile();
    localStorage.setItem(
      'smartrecruit_profile_draft:candidate-id',
      JSON.stringify({ step: 2, form: { firstName, lastName, email, phone: null, location: 'Sfax', skills: [], experiences: [], education: [], languages: [] } }),
    );
    api.getMyProfile.mockResolvedValue(makeProfile());
    show();
    expect(await screen.findByLabelText('Soft skills')).toBeInTheDocument();
  });
});

describe('loading, links and optional fields', () => {
  const at = (route: string) => renderAt(<CandidateProfilePage />, { route, path: '/candidate/profile', account });
  const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('offers a retry when the profile cannot be read, instead of an empty form', async () => {
    api.getMyProfile.mockRejectedValueOnce(new HttpError(503));
    api.getMyProfile.mockResolvedValue(makeProfile());
    show();
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    expect(screen.queryByText('Profil à créer')).not.toBeInTheDocument();
    fireEvent.click(retry);
    expect(await screen.findByLabelText(/Prénom/)).toHaveValue('Amira');
  });

  it('creates the profile with every field, blank ones sent as null', async () => {
    api.getMyProfile.mockRejectedValue(new HttpError(404));
    api.saveMyProfile.mockImplementation(async (request) => makeProfile({ ...request }));
    at('/candidate/profile?welcome=1');
    expect(await screen.findByText('Bienvenue sur SmartRecruit')).toBeInTheDocument();
    type(/Prénom/, 'Nour');
    type(/Nom$/, 'Ben Amor');
    type('Email de contact', 'nour@demo.tn');
    type('Téléphone', '   ');
    type('Titre professionnel', ' Développeuse Java ');
    type('Présentation', 'Bonjour');
    expect(screen.getByText(/en quelques phrases\. 7 \/ /)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Expérience/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une formation' }));
    type('Diplôme', 'Master');
    type('Établissement', 'ESPRIT');
    type('Année', '2021');
    fireEvent.click(screen.getByRole('button', { name: /Compétences/ }));
    type('Centres d’intérêt', 'Échecs');
    fireEvent.keyDown(screen.getByLabelText('Centres d’intérêt'), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Créer mon profil' }));

    expect(await screen.findByText('Profil créé. Vous pouvez maintenant déposer votre CV.')).toBeInTheDocument();
    expect(api.saveMyProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        firstName: 'Nour', lastName: 'Ben Amor', email: 'nour@demo.tn', phone: null, location: null, headline: 'Développeuse Java', about: 'Bonjour',
        education: [{ degree: 'Master', institution: 'ESPRIT', year: 2021 }], interests: ['Échecs'],
      }),
    );
  });

  it('opens the step and the panel named in the link (FE-USER-14)', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = function () {
      scroll(this.id);
    };
    api.getMyProfile.mockResolvedValue(makeProfile());
    const first = at('/candidate/profile?step=3#cv');
    expect(await screen.findByRole('heading', { name: 'Compétences et langues' })).toBeInTheDocument();
    await waitFor(() => expect(scroll).toHaveBeenCalledWith('cv'));
    first.unmount();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    at('/candidate/profile?step=9');
    expect(await screen.findByLabelText(/Prénom/)).toBeInTheDocument();
  });

  it('ignores a draft that cannot be read', async () => {
    localStorage.setItem('smartrecruit_profile_draft:candidate-id', '{broken');
    api.getMyProfile.mockResolvedValue(makeProfile());
    show();
    expect(await screen.findByLabelText(/Prénom/)).toHaveValue('Amira');
    expect(screen.queryByText('Brouillon restauré')).not.toBeInTheDocument();
  });
});
