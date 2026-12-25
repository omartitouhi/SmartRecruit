import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applicationsApi } from '../../api/applications';
import { copilotApi, type CopilotAction, type CopilotAnswer, type CopilotSource } from '../../api/copilot';
import { messagesApi } from '../../api/messages';
import { sourcingApi } from '../../api/talents';
import { APPLICATIONS_CHANGED_EVENT } from '../../lib/copilot';
import { HttpError } from '../../lib/errors';
import { RecruiterCopilot } from './RecruiterCopilot';

vi.mock('../../api/copilot', async (original) => ({
  ...(await original<typeof import('../../api/copilot')>()),
  copilotApi: { status: vi.fn(), ask: vi.fn() },
}));
vi.mock('../../api/applications', () => ({ applicationsApi: { bulkMove: vi.fn() } }));
vi.mock('../../api/messages', () => ({ messagesApi: { send: vi.fn() } }));
vi.mock('../../api/talents', () => ({ sourcingApi: { invite: vi.fn() } }));

const JOB = '1a2b3c4d-0000-4000-8000-000000000001';
const source = (over: Partial<CopilotSource>): CopilotSource => ({
  ref: 'C-00000001', kind: 'APPLICATION', label: 'Amira Trabelsi', detail: '', evidence: [], jobId: JOB,
  applicationId: 'app-1', candidateId: 'cand-1', firstName: 'Amira', anonymous: false, ...over,
});
const amira = source({ detail: 'Développeur Java · score 82 %', evidence: ['Compétences : Java présent'] });
const hidden = source({ ref: 'C-00000002', label: 'Candidat n°2', applicationId: 'app-2', candidateId: 'cand-2', firstName: null, anonymous: true });
const talent = source({ ref: 'T-00000003', kind: 'TALENT', label: 'Dora Hamdi', jobId: null, applicationId: null, candidateId: 'cand-3' });
const offer = source({ ref: 'O-1a2b3c4d', kind: 'OFFER', label: 'Développeur Java', applicationId: null, candidateId: null });
const answer = (over: Partial<CopilotAnswer> = {}): CopilotAnswer => ({
  reply: 'Voici [C-00000001].', sources: [amira], actions: [], engine: 'llm', limitation: null, unverifiedNumbers: [], ...over,
});
const action = (over: Partial<CopilotAction>): CopilotAction => ({
  type: 'REJECT', jobId: JOB, jobTitle: 'Développeur Java', recipients: [amira, hidden], message: 'Bonjour {prenom}, merci pour « {offre} ».',
  rejectionReason: 'SKILLS', status: 'REJECTED', stageId: null, stageName: null, ...over,
});

const api = vi.mocked(copilotApi);
function Go() {
  const navigate = useNavigate();
  return <button onClick={() => navigate('/interviews/abc')}>Entretien</button>;
}
function show(route = `/recruiter/jobs/${JOB}/candidates`) {
  render(
    <MemoryRouter initialEntries={[route]}>
      <RecruiterCopilot />
      <Go />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Copilote' }));
}
const ask = async (text: string) => {
  await userEvent.type(screen.getByLabelText('Votre demande au copilote'), `${text}{Enter}`);
};
/** Opens the panel on an answer that prepares `prepared`. */
async function prepare(prepared: CopilotAction) {
  api.ask.mockResolvedValue(answer({ actions: [prepared] }));
  show();
  await ask('Prépare');
  return within(await screen.findByRole('form'));
}

beforeEach(() => {
  vi.resetAllMocks();
  api.status.mockResolvedValue({ engine: 'llm', limitation: null });
  api.ask.mockResolvedValue(answer());
});

describe('recruiter copilot (FE-COPILOT-01)', () => {
  it('answers about the offer of the page, with names linked to their sources', async () => {
    show();
    await ask('Le meilleur ?');
    expect(api.ask).toHaveBeenCalledWith({ message: 'Le meilleur ?', jobId: JOB, history: [], known: [] });
    const [inReply, inSources] = await screen.findAllByRole('link', { name: 'Amira Trabelsi' });
    expect(inReply).toHaveAttribute('href', `/recruiter/jobs/${JOB}/candidates?id=app-1`);
    expect(inSources).toHaveAttribute('href', `/recruiter/jobs/${JOB}/candidates?id=app-1`);
    expect(screen.getByText('Compétences : Java présent')).toBeInTheDocument();
    expect(screen.queryByText(/C-00000001/)).not.toBeInTheDocument();
    expect(screen.queryByText(/OPENROUTER_API_KEY/)).not.toBeInTheDocument();
  });

  it('sends the conversation back, without errors, and forgets it on demand', async () => {
    api.ask.mockRejectedValueOnce(new HttpError(429, 'Trop de messages : attendez une minute.'));
    show('/recruiter');
    fireEvent.click(screen.getByRole('button', { name: 'Où en sont mes offres ?' }));
    expect(await screen.findByText('Trop de messages : attendez une minute.')).toBeInTheDocument();
    api.ask.mockResolvedValue(answer({ reply: '[T-00000003] ou [O-1a2b3c4d]', sources: [talent, offer] }));
    await ask('Java');
    expect((await screen.findAllByRole('link', { name: 'Dora Hamdi' }))[0]).toHaveAttribute('href', '/recruiter/talents?id=cand-3');
    expect(screen.getAllByRole('link', { name: 'Développeur Java' })[0]).toHaveAttribute('href', `/recruiter/jobs/${JOB}/candidates`);
    await ask('Invite');
    expect(api.ask).toHaveBeenLastCalledWith({
      message: 'Invite',
      history: [
        { role: 'user', text: 'Où en sont mes offres ?' },
        { role: 'user', text: 'Java' },
        { role: 'assistant', text: '[T-00000003] ou [O-1a2b3c4d]' },
      ],
      known: [talent, offer],
    });
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'Dora Hamdi' }).length).toBeGreaterThan(2));
    fireEvent.click(screen.getByRole('button', { name: 'Nouvelle conversation' }));
    expect(screen.queryByText('Invite')).not.toBeInTheDocument();
  });

  it('drops the answer of a conversation that was restarted', async () => {
    let reply!: (a: CopilotAnswer) => void;
    api.ask.mockReturnValue(new Promise((resolve) => (reply = resolve)));
    show();
    await ask('Lent');
    expect(screen.getByText('Je consulte vos données…')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Nouvelle conversation' }));
    reply(answer({ reply: 'Trop tard', sources: [] }));
    await Promise.resolve();
    expect(screen.queryByText('Trop tard')).not.toBeInTheDocument();
    expect(screen.queryByText('Je consulte vos données…')).not.toBeInTheDocument();
  });

  it('says what is missing for real conversations, once', async () => {
    api.status.mockResolvedValue({ engine: 'rules', limitation: 'NO_KEY' });
    api.ask.mockResolvedValue(answer({ engine: 'rules', limitation: 'NO_KEY' }));
    show();
    expect(await screen.findByText(/Ajoutez OPENROUTER_API_KEY dans le fichier .env/)).toBeInTheDocument();
    await ask('Classe');
    await screen.findAllByRole('link', { name: 'Amira Trabelsi' });
    expect(screen.getAllByText(/OPENROUTER_API_KEY/)).toHaveLength(1);
  });

  it('warns about a failed model and about figures it cannot verify', async () => {
    api.status.mockRejectedValue(new HttpError(503));
    api.ask.mockResolvedValue(answer({ limitation: 'LLM_FAILED', unverifiedNumbers: ['57', '120'] }));
    show();
    await ask('Classe');
    expect(await screen.findByText(/Le modèle de langage n’a pas répondu/)).toBeInTheDocument();
    expect(screen.getByText(/à vérifier : 57, 120/)).toBeInTheDocument();
  });

  it('closes with Escape, and stays out of an interview room', async () => {
    show();
    fireEvent.keyDown(screen.getByLabelText('Votre demande au copilote'), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Copilote' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Entretien' }));
    expect(screen.queryByRole('button', { name: 'Copilote' })).not.toBeInTheDocument();
  });
});

describe('actions prepared by the copilot (AI-COPILOT-01)', () => {
  it('refuses only the people kept, once confirmed, and never twice', async () => {
    const changed = vi.fn();
    window.addEventListener(APPLICATIONS_CHANGED_EVENT, changed);
    vi.mocked(applicationsApi.bulkMove).mockResolvedValue({ updated: [{ id: 'app-1' }] as never, failed: [] });
    const card = await prepare(action({}));
    expect(applicationsApi.bulkMove).not.toHaveBeenCalled();
    fireEvent.click(card.getByRole('checkbox', { name: 'Candidat n°2' }));
    fireEvent.change(card.getByLabelText(/Message aux candidats/), { target: { value: 'Merci {prenom}' } });
    fireEvent.click(card.getByRole('button', { name: 'Refuser 1 candidature' }));
    expect(await screen.findByText('1 candidature : refus enregistré.')).toBeInTheDocument();
    expect(applicationsApi.bulkMove).toHaveBeenCalledWith({
      applicationIds: ['app-1'], status: 'REJECTED', message: 'Merci {prenom}', rejectionReason: 'SKILLS',
    });
    expect(changed).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copilote' }));
    expect(screen.queryByRole('form', { name: 'Refus à confirmer' })).not.toBeInTheDocument();
    window.removeEventListener(APPLICATIONS_CHANGED_EVENT, changed);
  });

  it('asks for a reason before a refusal, and can be dismissed', async () => {
    const card = await prepare(action({ rejectionReason: null }));
    fireEvent.click(card.getByRole('button', { name: 'Refuser 2 candidatures' }));
    expect(card.getByText('Choisissez un motif : le candidat saura quoi améliorer.')).toBeInTheDocument();
    fireEvent.change(card.getByLabelText('Motif du refus'), { target: { value: 'EXPERIENCE' } });
    fireEvent.click(card.getByRole('button', { name: 'Ignorer' }));
    expect(screen.getByText('Action ignorée : rien n’a été envoyé.')).toBeInTheDocument();
    expect(applicationsApi.bulkMove).not.toHaveBeenCalled();
  });

  it('writes to each person with their own name, a hidden one without', async () => {
    vi.mocked(messagesApi.send).mockResolvedValueOnce({} as never).mockRejectedValueOnce(new HttpError(409, 'Candidature retirée.'));
    const card = await prepare(action({ type: 'MESSAGE', status: null, rejectionReason: null }));
    fireEvent.click(card.getByRole('button', { name: 'Envoyer' }));
    expect(await screen.findByText('1 message : envoi terminé.')).toBeInTheDocument();
    expect(vi.mocked(messagesApi.send).mock.calls).toEqual([
      ['app-1', 'Bonjour Amira, merci pour « Développeur Java ».'],
      ['app-2', 'Bonjour, merci pour « Développeur Java ».'],
    ]);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toContain('Candidat n°2 : Candidature retirée.');
  });

  it('does not send an empty message', async () => {
    const card = await prepare(action({ type: 'MESSAGE', message: ' ' }));
    fireEvent.click(card.getByRole('button', { name: 'Envoyer' }));
    expect(card.getByText('Écrivez le message à envoyer.')).toBeInTheDocument();
    expect(messagesApi.send).not.toHaveBeenCalled();
  });

  it('moves to a stage, says who could not be moved, and keeps the card after an outage', async () => {
    vi.mocked(applicationsApi.bulkMove)
      .mockRejectedValueOnce(new HttpError(503, 'Service indisponible.'))
      .mockResolvedValueOnce({ updated: [{ id: 'app-1' }] as never, failed: [{ applicationId: 'app-2', error: 'Déjà refusée.' }] });
    const card = await prepare(action({ type: 'MOVE', status: 'INTERVIEW', stageId: 's1', stageName: 'Entretien équipe', message: '', rejectionReason: null }));
    fireEvent.click(card.getByRole('button', { name: 'Déplacer 2 candidatures' }));
    expect(await card.findByText('Service indisponible.')).toBeInTheDocument();
    fireEvent.click(card.getByRole('button', { name: 'Déplacer 2 candidatures' }));
    expect(await screen.findByText('1 candidature : passage à « Entretien équipe » enregistré.')).toBeInTheDocument();
    expect(applicationsApi.bulkMove).toHaveBeenLastCalledWith({ applicationIds: ['app-1', 'app-2'], status: 'INTERVIEW', stageId: 's1' });
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toContain('Candidat n°2 : Déjà refusée.');
  });

  it('invites people to apply', async () => {
    vi.mocked(sourcingApi.invite).mockResolvedValue();
    const card = await prepare(action({ type: 'INVITE', recipients: [talent], message: '' }));
    expect(card.queryByRole('textbox')).not.toBeInTheDocument();
    fireEvent.click(card.getByRole('button', { name: 'Inviter 1 personne' }));
    expect(await screen.findByText('1 invitation : envoi terminé.')).toBeInTheDocument();
    expect(sourcingApi.invite).toHaveBeenCalledWith(JOB, 'cand-3');
  });
});
