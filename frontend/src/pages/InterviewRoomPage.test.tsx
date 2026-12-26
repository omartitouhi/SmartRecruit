import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { interviewRoomApi, type RoomInfo } from '../api/interviewRoom';
import { callNotesApi, type CallNotesState } from '../api/callNotes';
import { HttpError } from '../lib/errors';
import type { CallState } from '../lib/meshCall';
import { FakeStream, stubMedia } from '../test/media';
import { renderAt } from '../test/render';
import type { Account, Role } from '../types';
import { codeIn, typeCode } from '../test/codeEditor';
import { InterviewRoomPage } from './InterviewRoomPage';

const mesh = vi.hoisted(() => ({
  emit: (_: unknown) => {}, setTrack: vi.fn(), setMedia: vi.fn(), start: vi.fn(), say: vi.fn(async () => {}), leave: vi.fn(),
}));
vi.mock('../lib/meshCall', async (original) => ({
  ...(await original<typeof import('../lib/meshCall')>()),
  MeshCall: class {
    setTrack = mesh.setTrack;
    setMedia = mesh.setMedia;
    start = mesh.start;
    say = mesh.say;
    leave = mesh.leave;
    constructor(_api: unknown, _id: string, _media: unknown, onChange: (state: unknown) => void) {
      mesh.emit = onChange;
    }
  },
}));
const mic = vi.hoisted(() => ({ passage: (_: unknown) => {}, stop: vi.fn(), listen: vi.fn() }));
vi.mock('../lib/passages', async (original) => ({
  ...(await original<typeof import('../lib/passages')>()),
  listen: (track: unknown, onPassage: (passage: unknown) => void) => {
    mic.listen(track);
    mic.passage = onPassage;
    return mic.stop;
  },
}));
vi.mock('../components/domain/InterviewEvaluationPanel', () => ({ InterviewEvaluationPanel: () => <p>Grille</p> }));

const MIN = 60_000;
const at = (minutes: number) => new Date(Date.now() + minutes * MIN).toISOString();
const room = (starts: number): RoomInfo => ({
  applicationId: 'app', jobId: 'job', candidateId: 'cand', jobTitle: 'Développeur Java', candidateName: 'Nora Ben Ali', type: 'TECHNICAL',
  scheduledAt: at(starts), durationMinutes: 45, opensAt: at(starts - 15), closesAt: at(starts + 105), open: true,
});
const state = (change: Partial<CallState> = {}): CallState => ({
  status: 'live', peers: [], me: null, chat: [], closesAt: null, offline: false, error: null, ...change,
});
const peer = (change = {}) => ({
  peerId: 'p1', displayName: 'Nora Ben Ali', candidate: true, me: false, micOn: false, camOn: true, sharing: false,
  stream: new FakeStream() as unknown as MediaStream, link: 'connected' as const, ...change,
});
const info = vi.spyOn(interviewRoomApi, 'info');
const notes = vi.spyOn(callNotesApi, 'state');
const noted = (change: Partial<CallNotesState> = {}): CallNotesState => ({ available: true, status: null, agreedAt: null, rounds: [], retentionDays: 180, ...change });
const show = (role: Role = 'RECRUITER') =>
  renderAt(<InterviewRoomPage />, { route: '/interviews/app', path: '/interviews/:applicationId', account: { id: 'u', role } as Account });
const send = (change: Partial<CallState>) => act(() => mesh.emit(state(change)));

describe('interview room (FE-INT-06)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubMedia();
    info.mockResolvedValue(room(5));
    notes.mockResolvedValue(noted({ available: false }));
  });

  async function enter(role?: Role) {
    const user = userEvent.setup();
    show(role);
    const button = await screen.findByRole('button', { name: 'Entrer dans la salle' });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    await waitFor(() => expect(mesh.start).toHaveBeenCalled());
    return user;
  }

  it('lets one check the devices, but not enter before the room opens', async () => {
    info.mockResolvedValue(room(60));
    const user = userEvent.setup();
    show('CANDIDATE');
    expect(await screen.findByRole('heading', { name: 'Entretien technique' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Entrer dans la salle' })).toBeDisabled();
    expect(screen.getByText(/La salle ouvre le/)).toBeInTheDocument();
    await user.selectOptions(await screen.findByLabelText('Micro'), 'audio-2');
    await user.click(screen.getByRole('button', { name: 'Couper le micro' }));
    await user.click(screen.getByRole('button', { name: 'Couper la caméra' }));
    expect(screen.getByRole('button', { name: 'Activer la caméra' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activer le micro' })).toBeInTheDocument();
  });

  it('explains a refused camera and tries again', async () => {
    const devices = stubMedia({ getUserMedia: vi.fn().mockRejectedValue(new DOMException('', 'NotAllowedError')) });
    const user = userEvent.setup();
    show();
    expect(await screen.findByText(/L’accès à la caméra ou au micro est refusé/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(devices.getUserMedia).toHaveBeenCalledTimes(4);
  });

  it('opens the shared editor and runs its code', async () => {
    const run = vi.spyOn(interviewRoomApi, 'run').mockResolvedValue({ status: 'OK', stdout: 'résultat 42', stderr: '', durationMs: 90 });
    const user = await enter('CANDIDATE');
    await send({ me: { ...peer(), me: true, displayName: 'Nora' } });
    const button = screen.getByRole('button', { name: 'Éditeur de code' });
    await user.click(button);
    await typeCode('Code partagé', 'print(42)');
    await user.type(screen.getByLabelText('Entrée partagée'), '1');
    await user.click(screen.getByRole('button', { name: 'Lancer le code' }));
    expect(await screen.findByText('résultat 42')).toBeInTheDocument();
    expect(run).toHaveBeenCalledWith('app', 'p1', 'PYTHON', 'print(42)', '1');
    run.mockRejectedValue(new HttpError(409, 'Attendez la fin'));
    await user.click(screen.getByRole('button', { name: 'Lancer le code' }));
    expect(await screen.findByText('Attendez la fin')).toBeInTheDocument();
    // Closing the panel loses nothing.
    await user.click(button);
    await user.click(button);
    expect(await codeIn('Code partagé')).toBe('print(42)');
  });

  it('shows the others, the chat with its unread count, and shares the screen', async () => {
    const user = await enter();
    await send({});
    expect(screen.getByText('Le candidat n’est pas encore là.')).toBeInTheDocument();
    await send({ peers: [peer()], chat: [{ id: 1, from: 'p1', author: 'Nora Ben Ali', content: 'https://exemple.tn', sentAt: at(0) }], offline: true });
    expect(screen.getByLabelText('Nora Ben Ali', { selector: 'video' })).toBeVisible();
    expect(screen.getByText('Micro coupé')).toBeInTheDocument();
    expect(screen.getByText(/L’appel continue/)).toBeInTheDocument();

    const chatButton = screen.getByRole('button', { name: 'Discussion' });
    expect(within(chatButton).getByText('1')).toBeInTheDocument();
    await user.click(chatButton);
    expect(within(chatButton).queryByText('1')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'https://exemple.tn' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Votre message'), 'Bonjour{Enter}');
    expect(mesh.say).toHaveBeenCalledWith('Bonjour');

    await user.click(screen.getByRole('button', { name: 'Partager mon écran' }));
    expect(await screen.findByText('Vous partagez votre écran')).toBeInTheDocument();
    expect(mesh.setMedia).toHaveBeenLastCalledWith({ micOn: true, camOn: true, sharing: true });
    await user.click(screen.getByRole('button', { name: 'Arrêter le partage' }));
    expect(mesh.setMedia).toHaveBeenLastCalledWith({ micOn: true, camOn: true, sharing: false });

    await user.click(screen.getByRole('button', { name: 'Questions et évaluation' }));
    expect(screen.getByRole('button', { name: 'Préparer l’entretien' })).toBeVisible();
  });

  it('ends the call, offers to come back, and hides recruiter tools from the candidate', async () => {
    const user = await enter('CANDIDATE');
    await send({ peers: [peer({ displayName: 'Carthage Fret', link: 'connecting' })] });
    expect(screen.getByText('Connexion…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Questions et évaluation' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Quitter l’appel' }));
    expect(mesh.leave).toHaveBeenCalled();
    await send({ status: 'left' });
    expect(screen.getByRole('heading', { name: 'Vous avez quitté la salle' })).toBeInTheDocument();
    expect(screen.queryByText('Grille')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Revenir dans la salle' }));
    expect(await screen.findByRole('button', { name: 'Entrer dans la salle' })).toBeInTheDocument();
  });

  it('says why there is no room', async () => {
    info.mockRejectedValue(new HttpError(409, 'Aucun entretien confirmé pour cette candidature'));
    show('CANDIDATE');
    expect(await screen.findByText('Aucun entretien confirmé pour cette candidature')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voir la candidature' })).toHaveAttribute('href', '/candidate/applications?id=app');
  });

  describe('notes of the AI (FE-NOTES-01)', () => {
    it('are offered by the recruiter, who waits for the candidate', async () => {
      notes.mockResolvedValue(noted());
      const request = vi.spyOn(callNotesApi, 'request').mockResolvedValue(noted({ status: 'REQUESTED' }));
      const user = userEvent.setup();
      show();
      await user.click(await screen.findByRole('button', { name: 'Proposer au candidat' }));
      expect(request).toHaveBeenCalledWith('app');
      expect(await screen.findByText(/le candidat n’a pas encore répondu/)).toBeInTheDocument();
    });

    it('start once the candidate agrees, and stop at their word', async () => {
      notes.mockResolvedValue(noted({ status: 'REQUESTED' }));
      const answer = vi.spyOn(callNotesApi, 'answer').mockImplementation(async (_, agreed) => {
        const next = noted({ status: agreed ? 'AGREED' : 'REFUSED', agreedAt: at(0) });
        notes.mockResolvedValue(next);
        return next;
      });
      const stop = vi.spyOn(callNotesApi, 'stop').mockImplementation(async () => {
        notes.mockResolvedValue(noted({ status: 'REFUSED', agreedAt: at(0) }));
        return noted({ status: 'REFUSED', agreedAt: at(0) });
      });
      const add = vi.spyOn(callNotesApi, 'addPassage').mockResolvedValue(undefined);
      const user = await enter('CANDIDATE');
      await user.click(await screen.findByRole('button', { name: 'Accepter les notes' }));
      expect(answer).toHaveBeenCalledWith('app', true);
      expect(await screen.findByText('L’IA prend des notes')).toBeInTheDocument();
      await waitFor(() => expect(mic.listen).toHaveBeenCalledTimes(1));
      await act(async () => mic.passage({ wav: new Blob(['x']), startedAt: Date.now() }));
      expect(add).toHaveBeenCalledWith('app', expect.any(String), expect.any(Number), expect.any(Blob));
      add.mockRejectedValue({ status: 400 });
      await act(async () => mic.passage({ wav: new Blob(['x']), startedAt: Date.now() }));
      expect(await screen.findByText(/n’ont pas pu être notés : 1/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Arrêter les notes' }));
      expect(stop).toHaveBeenCalled();
      expect(await screen.findByText('Vous avez arrêté les notes de l’IA.')).toBeInTheDocument();
      // What was being said is thrown away.
      expect(mic.stop).toHaveBeenLastCalledWith(false);
      expect(screen.getByRole('button', { name: 'Reprendre les notes' })).toBeInTheDocument();
    });

    it('can be refused, without a trace against the candidate', async () => {
      notes.mockResolvedValue(noted({ status: 'REQUESTED' }));
      vi.spyOn(callNotesApi, 'answer').mockResolvedValue(noted({ status: 'REFUSED' }));
      const user = userEvent.setup();
      const candidate = show('CANDIDATE');
      await user.click(await screen.findByRole('button', { name: 'Refuser' }));
      expect(await screen.findByText(/Vous avez refusé les notes de l’IA/)).toBeInTheDocument();
      candidate.unmount();
      notes.mockResolvedValue(noted({ status: 'REFUSED' }));
      show();
      expect(await screen.findByText(/Ce choix ne doit pas compter contre lui/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Proposer au candidat' })).not.toBeInTheDocument();
    });

    it('keep the last words when the call ends, and lead to the notes', async () => {
      notes.mockResolvedValue(noted({ status: 'AGREED', agreedAt: at(0), rounds: [1] }));
      await enter();
      await waitFor(() => expect(mic.listen).toHaveBeenCalled());
      expect(screen.getByRole('button', { name: 'Arrêter les notes' })).toBeInTheDocument();
      await send({ status: 'left' });
      expect(mic.stop).toHaveBeenLastCalledWith(true);
      expect(await screen.findByRole('link', { name: 'Lire les notes' })).toHaveAttribute('href', '/recruiter/interview-notes/app');
    });

    it('say who stopped them, and why an action failed', async () => {
      notes.mockResolvedValue(noted({ status: 'STOPPED' }));
      const candidate = show('CANDIDATE');
      expect(await screen.findByText('Le recruteur a arrêté les notes de l’IA.')).toBeInTheDocument();
      candidate.unmount();
      vi.spyOn(callNotesApi, 'request').mockRejectedValue(new HttpError(503, 'Transcription arrêtée'));
      const user = userEvent.setup();
      show();
      await user.click(await screen.findByRole('button', { name: 'Proposer de reprendre' }));
      expect(await screen.findByText('Transcription arrêtée')).toBeInTheDocument();
    });
  });
});
