import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob } from '../../../lib/download';
import { makeAccount, makeProfile } from '../../../test/fixtures';
import { mockHttp, sentBody } from '../../../test/http';
import { renderAt } from '../../../test/render';
import type { CandidateProfile, Education, Experience, Portfolio } from '../../../types';
import { CvPanel } from './CvPanel';
import { DeleteAccountPanel } from './DeleteAccountPanel';
import { EducationEditor, ExperienceEditor } from './Editors';
import { PhotoField } from './PhotoField';
import { PortfolioPanel } from './PortfolioPanel';
import { ResumePanel } from './ResumePanel';

vi.mock('../../../lib/download', () => ({ downloadBlob: vi.fn() }));

const account = makeAccount('CANDIDATE', { id: 'candidate-id' });
let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = (ui: Parameters<typeof renderAt>[0]) => renderAt(ui, { route: '/candidate/profile', account });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  replies = {};
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`]);
  vi.mocked(downloadBlob).mockClear();
  // jsdom has no object URLs.
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('portfolio (FE-USER-07)', () => {
  const URL_ = '/users/candidates/me/portfolio';
  const draft: Portfolio = { slug: 'amira', published: false, githubUrl: null, linkedinUrl: null, websiteUrl: null, projects: [], sections: ['SKILLS'] };

  it('refuses a bad address, links that are not https and a project without a title', async () => {
    replies[`get ${URL_}`] = { data: draft };
    show(<PortfolioPanel />);
    fireEvent.change(await screen.findByLabelText('Adresse de la page'), { target: { value: 'É!' } });
    type('GitHub', 'http://github.com/a');
    type('LinkedIn', 'linkedin');
    type('Site personnel', 'ftp://a.tn');
    click('Ajouter un projet');
    type('Lien', 'colis.tn');
    click('Enregistrer le portfolio');
    expect(await screen.findByText(/De 3 à 40 caractères/)).toBeInTheDocument();
    expect(screen.getAllByText('L’adresse doit commencer par https://')).toHaveLength(4);
    expect(screen.getByText('Donnez un titre au projet.')).toBeInTheDocument();
    expect(sent('put', URL_)).toHaveLength(0);
  });

  it('saves trimmed projects, links and shared parts, then offers the public link', async () => {
    replies[`get ${URL_}`] = { data: draft };
    show(<PortfolioPanel />);
    fireEvent.change(await screen.findByLabelText('Adresse de la page'), { target: { value: 'Amira-T' } });
    expect(screen.getByText(/\/p\/amira-t$/)).toBeInTheDocument();
    type('GitHub', ' https://github.com/amira ');
    click('Ajouter un projet');
    click('Ajouter un projet');
    const [first, second] = screen.getAllByRole('group', { name: /^Projet \d/ });
    fireEvent.change(within(first).getByLabelText('Titre'), { target: { value: ' Colis ' } });
    fireEvent.change(within(first).getByLabelText('Description'), { target: { value: ' Une API. ' } });
    const tech = within(first).getByLabelText('Technologies');
    fireEvent.change(tech, { target: { value: 'Java' } });
    fireEvent.keyDown(tech, { key: 'Enter' });
    fireEvent.click(within(second).getByRole('button', { name: 'Retirer ce projet' }));
    fireEvent.click(screen.getByLabelText('Ville'));
    fireEvent.click(screen.getByLabelText('Compétences'));
    fireEvent.click(screen.getByLabelText(/Portfolio public/));
    expect(screen.queryByRole('button', { name: 'Copier le lien' })).not.toBeInTheDocument();

    const expected: Portfolio = {
      slug: 'amira-t', published: true, githubUrl: 'https://github.com/amira', linkedinUrl: null, websiteUrl: null,
      projects: [{ title: 'Colis', description: 'Une API.', url: null, technologies: ['Java'] }],
      sections: ['LOCATION'],
    };
    replies[`put ${URL_}`] = { data: expected };
    click('Enregistrer le portfolio');
    expect(await screen.findByText('Portfolio en ligne.')).toBeInTheDocument();
    expect(sentBody(sent('put', URL_)[0])).toEqual(expected);
    expect(screen.getByRole('button', { name: 'Copier le lien' })).toBeInTheDocument();
  });

  it('shows an address already taken, then says when the page stays private', async () => {
    replies[`get ${URL_}`] = { data: { ...draft, websiteUrl: 'https://amira.tn', linkedinUrl: 'https://www.linkedin.com/in/a' } };
    replies[`put ${URL_}`] = { status: 409, data: { message: 'Adresse prise', fieldErrors: { slug: 'Cette adresse est déjà prise.' } } };
    show(<PortfolioPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer le portfolio' }));
    expect(await screen.findByText('Cette adresse est déjà prise.')).toBeInTheDocument();
    expect(screen.getByText('Adresse prise')).toBeInTheDocument();
    replies[`put ${URL_}`] = { data: draft };
    click('Enregistrer le portfolio');
    expect(await screen.findByText('Portfolio enregistré, non publié.')).toBeInTheDocument();
    expect(screen.queryByText('Adresse prise')).not.toBeInTheDocument();
  });

  it('stops at 20 projects', async () => {
    const projects = Array.from({ length: 20 }, (_, i) => ({ title: `P${i}`, description: null, url: null, technologies: [] }));
    replies[`get ${URL_}`] = { data: { ...draft, projects } };
    show(<PortfolioPanel />);
    expect(await screen.findByText('Projet 20')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ajouter un projet' })).not.toBeInTheDocument();
  });

  it('offers a retry when the portfolio cannot be read', async () => {
    replies[`get ${URL_}`] = { status: 503 };
    show(<PortfolioPanel />);
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    replies[`get ${URL_}`] = { data: draft };
    fireEvent.click(retry);
    expect(await screen.findByLabelText('Adresse de la page')).toHaveValue('amira');
  });
});

describe('experience and education editors', () => {
  const latest = { experiences: [] as Experience[], education: [] as Education[] };
  function Experiences({ start = [], errors = {} }: { start?: Experience[]; errors?: Record<string, string> }) {
    const [items, setItems] = useState(start);
    return <ExperienceEditor items={items} errors={errors} onChange={(next) => (setItems(next), (latest.experiences = next))} />;
  }
  function Studies() {
    const [items, setItems] = useState<Education[]>([]);
    return <EducationEditor items={items} errors={{ 'education[0].degree': 'Le diplôme est obligatoire.' }} onChange={(next) => (setItems(next), (latest.education = next))} />;
  }

  it('fills an experience, ends it, then marks it as the current job again', () => {
    show(<Experiences errors={{ 'experiences[0].company': 'L’entreprise est obligatoire.' }} />);
    expect(screen.getByText(/Aucune expérience/)).toBeInTheDocument();
    click('Ajouter une expérience');
    expect(screen.getByText('L’entreprise est obligatoire.')).toBeInTheDocument();
    type('Intitulé du poste', 'Dev');
    type('Entreprise', 'Carthage Fret');
    type('Début', '2022-01');
    type('Description', 'Backend.');
    // A current job has no end date to type.
    expect(screen.getByLabelText('Fin')).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Poste actuel'));
    expect(screen.getByLabelText('Fin')).toHaveValue('2022-01');
    type('Fin', '2023-06');
    expect(latest.experiences).toEqual([{ title: 'Dev', company: 'Carthage Fret', startDate: '2022-01', endDate: '2023-06', description: 'Backend.' }]);
    type('Fin', '');
    expect(latest.experiences[0].endDate).toBeNull();
    fireEvent.click(screen.getByLabelText('Poste actuel'));
    fireEvent.click(screen.getByLabelText('Poste actuel'));
    expect(latest.experiences[0].endDate).toBeNull();
  });

  it('changes and removes only the chosen experience', () => {
    const x = (title: string): Experience => ({ title, company: 'X', startDate: '', endDate: null, description: '' });
    show(<Experiences start={[x('A'), x('B')]} />);
    const second = screen.getByRole('group', { name: 'Expérience 2' });
    fireEvent.change(within(second).getByLabelText('Intitulé du poste'), { target: { value: 'C' } });
    fireEvent.click(within(second).getByLabelText('Poste actuel'));
    expect(latest.experiences).toEqual([x('A'), { ...x('C'), endDate: '' }]);
    fireEvent.click(within(screen.getByRole('group', { name: 'Expérience 1' })).getByRole('button', { name: 'Retirer cette expérience' }));
    expect(latest.experiences.map((e) => e.title)).toEqual(['C']);
  });

  it('fills and removes a diploma, this year by default', () => {
    show(<Studies />);
    expect(screen.getByText('Aucune formation renseignée.')).toBeInTheDocument();
    click('Ajouter une formation');
    expect(screen.getByLabelText('Année')).toHaveValue(new Date().getFullYear());
    expect(screen.getByText('Le diplôme est obligatoire.')).toBeInTheDocument();
    click('Ajouter une formation');
    const second = within(screen.getByRole('group', { name: 'Formation 2' }));
    fireEvent.change(second.getByLabelText('Diplôme'), { target: { value: 'Master' } });
    fireEvent.change(second.getByLabelText('Établissement'), { target: { value: 'ESPRIT' } });
    fireEvent.change(second.getByLabelText('Année'), { target: { value: '2021' } });
    expect(latest.education[1]).toEqual({ degree: 'Master', institution: 'ESPRIT', year: 2021 });
    fireEvent.change(second.getByLabelText('Année'), { target: { value: '' } });
    expect(second.getByLabelText('Année')).toHaveValue(null);
    fireEvent.click(second.getByRole('button', { name: 'Retirer cette formation' }));
    expect(latest.education).toHaveLength(1);
  });
});

describe('CV panel', () => {
  const pdf = new File(['%PDF'], 'cv.pdf', { type: 'application/pdf' });
  const docx = new File(['PK'], 'cv.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const zone = () => document.querySelector('.dropzone') as HTMLElement;
  function Panel({ start }: { start: CandidateProfile | null }) {
    const [profile, setProfile] = useState(start);
    return <CvPanel profile={profile} onChange={setProfile} />;
  }

  it('sends a dropped Word file, without a preview', async () => {
    const post = 'post /users/candidates/me/cv';
    replies[post] = { data: makeProfile({ cvUrl: '/cv', cvAnalysisStatus: 'DONE', cvParsedAt: '2026-10-05T09:00:00Z' }) };
    show(<Panel start={makeProfile()} />);
    fireEvent.dragOver(zone());
    expect(zone()).toHaveAttribute('data-dragging', 'true');
    fireEvent.dragLeave(zone());
    expect(zone()).toHaveAttribute('data-dragging', 'false');
    fireEvent.drop(zone(), { dataTransfer: { files: [docx] } });
    expect(await screen.findByText('CV déposé. Analyse en cours.')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'post')).toHaveLength(1);
    expect(((calls[0].data as FormData).get('file') as File).name).toBe('cv.docx');
    expect(screen.getByText('cv.docx')).toBeInTheDocument();
    expect(screen.queryByTitle(/Aperçu/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Remplacer le CV/)).toBeEnabled();
  });

  it('ignores a drop without a profile, and a choice left empty', () => {
    const { unmount } = show(<Panel start={null} />);
    fireEvent.drop(zone(), { dataTransfer: { files: [pdf] } });
    expect(screen.getByText('Enregistrez d’abord votre profil.')).toBeInTheDocument();
    unmount();
    show(<Panel start={makeProfile()} />);
    fireEvent.change(screen.getByLabelText(/Déposer mon CV/), { target: { files: [] } });
    expect(calls).toHaveLength(0);
  });

  it('opens the stored CV in a new tab and frees it later, or says why it cannot', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const url = '/users/candidates/candidate-id/cv';
    replies[`get ${url}`] = { data: new Blob(['%PDF']) };
    show(<Panel start={makeProfile({ cvUrl: '/cv', cvAnalysisStatus: 'FAILED' })} />);
    expect(screen.getByText('L’analyse du CV a échoué')).toBeInTheDocument();
    expect(screen.getByText(/l’IA n’a pas pu le lire/)).toBeInTheDocument();
    click('Voir mon CV');
    await waitFor(() => expect(open).toHaveBeenCalledWith('blob:1', '_blank', 'noopener'));
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
    replies[`get ${url}`] = { status: 404 };
    click('Voir mon CV');
    expect(await screen.findByText('Ressource introuvable.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Voir mon CV' })).toBeEnabled());
    expect(open).toHaveBeenCalledTimes(1);
    replies[`get ${url}`] = { data: new Blob(['%PDF']) };
    click('Voir mon CV');
    await waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Ressource introuvable.')).not.toBeInTheDocument();
  });

  it('polls again after « Vérifier maintenant », even when a poll fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    replies['get /users/candidates/me'] = { status: 503 };
    show(<Panel start={makeProfile({ cvUrl: '/cv', cvAnalysisStatus: 'PENDING' })} />);
    await act(() => vi.advanceTimersByTimeAsync(3000 * 40 + 100));
    const before = calls.length;
    expect(before).toBe(40);
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(calls).toHaveLength(before);
    replies['get /users/candidates/me'] = { data: makeProfile({ cvUrl: '/cv', cvAnalysisStatus: 'DONE', cvParsedAt: '2026-10-05T09:00:00Z' }) };
    click('Vérifier maintenant');
    expect(screen.getByText('Analyse en cours')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(3100));
    expect(await screen.findByText('CV analysé')).toBeInTheDocument();
  });
});

describe('photo (FE-USER-08)', () => {
  const png = new File(['x'], 'moi.png', { type: 'image/png' });
  const context = { fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: '' };
  const origin = () => context.drawImage.mock.lastCall?.slice(1, 3);
  function Field({ start }: { start: CandidateProfile | null }) {
    const [profile, setProfile] = useState(start);
    return <PhotoField profile={profile} onSaved={setProfile} />;
  }
  const canvasReturns = (blob: Blob | null) => vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(blob));

  beforeEach(() => {
    context.drawImage.mockClear();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1000, height: 600, close: vi.fn() })));
  });

  async function pick() {
    show(<Field start={makeProfile()} />);
    fireEvent.change(screen.getByLabelText('Photo'), { target: { files: [png] } });
    return screen.findByRole('img', { name: /Recadrage/ });
  }

  it('waits for a profile, and refuses a photo over 20 Mo', () => {
    const { unmount } = show(<Field start={null} />);
    expect(screen.getByLabelText('Photo')).toBeDisabled();
    expect(screen.getByText('Créez d’abord votre profil pour ajouter une photo.')).toBeInTheDocument();
    unmount();
    show(<Field start={makeProfile()} />);
    fireEvent.change(screen.getByLabelText('Photo'), { target: { files: [] } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const heavy = new File(['x'], 'a.png', { type: 'image/png' });
    Object.defineProperty(heavy, 'size', { value: 20 * 1024 * 1024 + 1 });
    fireEvent.change(screen.getByLabelText('Photo'), { target: { files: [heavy] } });
    expect(screen.getByRole('alert')).toHaveTextContent('20 Mo au maximum');
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it('moves the crop only while the pointer is down, and stays inside the image', async () => {
    const canvas = await pick();
    expect(origin()).toEqual([200, 0]);
    fireEvent.pointerMove(canvas, { clientX: 100, clientY: 0 });
    expect(origin()).toEqual([200, 0]);
    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 5000, clientY: 0 });
    expect(origin()).toEqual([0, 0]);
    fireEvent.pointerCancel(canvas);
    fireEvent.pointerMove(canvas, { clientX: -5000, clientY: 0 });
    expect(origin()).toEqual([0, 0]);
    fireEvent.keyDown(canvas, { key: 'a' });
    expect(origin()).toEqual([0, 0]);
    fireEvent.keyDown(canvas, { key: 'ArrowRight' });
    expect(origin()).toEqual([30, 0]);
  });

  it('leaves the photo as it was on Annuler', async () => {
    await pick();
    click('Annuler');
    expect(screen.queryByRole('img', { name: /Recadrage/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Photo')).toBeEnabled();
    expect(calls).toHaveLength(0);
  });

  it('keeps the crop when the photo cannot be made or sent', async () => {
    canvasReturns(null);
    await pick();
    click('Enregistrer la photo');
    expect(await screen.findByRole('alert')).toHaveTextContent('Une erreur est survenue');
    expect(calls).toHaveLength(0);
    canvasReturns(new Blob(['x'], { type: 'image/jpeg' }));
    replies['put /users/candidates/me/photo'] = { status: 413 };
    click('Enregistrer la photo');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('trop volumineux'));
    expect(screen.getByRole('img', { name: /Recadrage/ })).toBeInTheDocument();
  });

  it('keeps a photo that could not be removed', async () => {
    replies['delete /users/candidates/me/photo'] = { status: 503 };
    show(<Field start={makeProfile({ photoUrl: '/api/v1/users/candidates/candidate-id/photo?v=1' })} />);
    click('Retirer la photo');
    expect(await screen.findByRole('alert')).toHaveTextContent('momentanément indisponible');
    expect(screen.getByRole('button', { name: 'Retirer la photo' })).toBeEnabled();
  });
});

describe('CV made from the profile (FE-USER-08)', () => {
  const URL_ = '/users/candidates/me/resume.pdf';

  it('previews each template and downloads the one shown', async () => {
    const blob = new Blob(['%PDF']);
    replies[`get ${URL_}`] = { data: blob };
    show(<ResumePanel profile={makeProfile()} />);
    expect(screen.queryByLabelText('Modèle')).not.toBeInTheDocument();
    click('Générer mon CV');
    expect(await screen.findByTitle('Aperçu du CV, modèle classique')).toHaveAttribute('src', 'blob:1');
    fireEvent.change(screen.getByLabelText('Modèle'), { target: { value: 'moderne' } });
    await waitFor(() => expect(screen.getByTitle('Aperçu du CV, modèle moderne')).toHaveAttribute('src', 'blob:2'));
    expect(sent('get', URL_).map((c) => c.params)).toEqual([{ template: 'classique' }, { template: 'moderne' }]);
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Télécharger' })).toBeEnabled());
    click('Télécharger');
    expect(downloadBlob).toHaveBeenCalledWith('cv-amira-trabelsi.pdf', blob);
  });

  it('stays on the template shown when another one cannot be made', async () => {
    replies[`get ${URL_}`] = { data: new Blob(['%PDF']) };
    show(<ResumePanel profile={makeProfile()} />);
    click('Générer mon CV');
    const template = await screen.findByLabelText('Modèle');
    await waitFor(() => expect(template).toBeEnabled());
    replies[`get ${URL_}`] = { status: 503 };
    fireEvent.change(template, { target: { value: 'moderne' } });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(template).toHaveValue('classique');
    expect(screen.getByTitle('Aperçu du CV, modèle classique')).toBeInTheDocument();
  });

  it('says when the CV cannot be made, and can try again', async () => {
    replies[`get ${URL_}`] = { status: 503 };
    show(<ResumePanel profile={makeProfile()} />);
    click('Générer mon CV');
    expect(await screen.findByRole('alert')).toHaveTextContent('momentanément indisponible');
    expect(screen.queryByRole('button', { name: 'Télécharger' })).not.toBeInTheDocument();
    replies[`get ${URL_}`] = { data: new Blob(['%PDF']) };
    click('Générer mon CV');
    expect(await screen.findByRole('button', { name: 'Actualiser' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('account deletion', () => {
  it('needs the word SUPPRIMER, then signs out and leaves for the home page', async () => {
    const { auth } = show(<DeleteAccountPanel />);
    click('Supprimer mon compte');
    type('Tapez SUPPRIMER pour confirmer', 'supprimer');
    expect(screen.getByRole('button', { name: 'Supprimer définitivement' })).toBeDisabled();
    type('Tapez SUPPRIMER pour confirmer', 'SUPPRIMER');
    click('Supprimer définitivement');
    expect(await screen.findByTestId('location')).toHaveTextContent('/');
    expect(screen.getByText('Votre compte et vos données ont été supprimés.')).toBeInTheDocument();
    expect(sent('delete', '/users/candidates/me')).toHaveLength(1);
    expect(auth.logout).toHaveBeenCalled();
  });

  it('stays signed in when the deletion fails, and forgets everything on Annuler', async () => {
    calls = mockHttp(() => ({ status: 503 }));
    const { auth } = show(<DeleteAccountPanel />);
    click('Supprimer mon compte');
    type('Tapez SUPPRIMER pour confirmer', 'SUPPRIMER');
    click('Supprimer définitivement');
    expect(await screen.findByRole('alert')).toHaveTextContent('momentanément indisponible');
    expect(auth.logout).not.toHaveBeenCalled();
    click('Annuler');
    click('Supprimer mon compte');
    expect(screen.getByLabelText('Tapez SUPPRIMER pour confirmer')).toHaveValue('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
