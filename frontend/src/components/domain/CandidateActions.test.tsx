import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeAccount } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { JobAlert, ThreadMessage } from '../../types';
import { AssistantChat } from './AssistantChat';
import { CreateAlertButton, JobAlertList } from './JobAlerts';
import { MessageThread } from './MessageThread';
import { ProgressionPlan } from './ProgressionPlan';
import { ReferralForm } from './ReferralForm';
import { ReportJobForm } from './ReportJobForm';

const JOB = '11111111-2222-3333-4444-555555555555';
let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = (ui: Parameters<typeof renderAt>[0], route = '/candidate') => renderAt(ui, { route, account: makeAccount('CANDIDATE') });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  replies = {};
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`]);
});

describe('messages of an application (FE-MSG-01)', () => {
  const message = (overrides: Partial<ThreadMessage>): ThreadMessage => ({
    id: 'm1', senderId: 'x', fromCandidate: true, content: 'Bonjour', sentAt: '2026-10-01T09:00:00Z', ...overrides,
  });
  const both = [message({}), message({ id: 'm2', fromCandidate: false, content: 'Merci' })];
  const THREAD = '/applications/app-1/messages';

  it('sends a message from the candidate and adds it to the conversation', async () => {
    replies[`get ${THREAD}`] = { data: { open: true, messages: [] } };
    replies[`post ${THREAD}`] = { status: 503 };
    show(<MessageThread applicationId="app-1" viewer="candidate" other="Carthage Fret" />);
    expect(await screen.findByText('Aucun message pour l’instant.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText('Votre message').closest('form')!);
    expect(sent('post', THREAD)).toHaveLength(0);

    type('Votre message', ' Bonjour ');
    click('Envoyer');
    expect(await screen.findByRole('alert')).toHaveTextContent('momentanément indisponible');
    expect(screen.getByLabelText('Votre message')).toHaveValue(' Bonjour ');
    replies[`post ${THREAD}`] = { data: message({}) };
    click('Envoyer');
    const log = within(screen.getByRole('list', { name: 'Conversation avec Carthage Fret' }));
    expect(await log.findByText(/^Vous ·/)).toBeInTheDocument();
    expect(sentBody(sent('post', THREAD)[1])).toEqual({ content: 'Bonjour' });
    expect(screen.getByLabelText('Votre message')).toHaveValue('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // The templates belong to the recruiters.
    expect(sent('get', '/applications/message-templates')).toHaveLength(0);
  });

  it('names each side for a recruiter and fills a message template', async () => {
    replies[`get ${THREAD}`] = { data: { open: true, messages: both } };
    replies['get /applications/message-templates'] = { data: [{ id: 't1', name: 'Relance', content: 'Bonjour {prenom}, pour {offre}.' }] };
    show(<MessageThread applicationId="app-1" viewer="recruiter" other="Amira Trabelsi" templateValues={{ prenom: 'Amira', offre: 'Dev Java' }} />);
    const [first, second] = await screen.findAllByRole('listitem');
    expect(first).toHaveTextContent(/^Amira Trabelsi ·.*Bonjour$/);
    expect(second).toHaveTextContent(/^Votre équipe ·.*Merci$/);
    expect(second).toHaveClass('chat__msg--me');
    fireEvent.change(await screen.findByLabelText('Partir d’un modèle'), { target: { value: 't1' } });
    expect(screen.getByLabelText('Votre message')).toHaveValue('Bonjour Amira, pour Dev Java.');
  });

  it('is read-only once the application is over, and offers a retry on a failure', async () => {
    replies[`get ${THREAD}`] = { status: 403 };
    show(<MessageThread applicationId="app-1" viewer="candidate" other="Carthage Fret" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Vous n’avez pas accès');
    replies[`get ${THREAD}`] = { data: { open: false, messages: both } };
    click('Réessayer');
    expect(await screen.findByText(/la conversation ne peut plus continuer/)).toBeInTheDocument();
    expect(screen.getByText(/^Carthage Fret ·/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Votre message')).not.toBeInTheDocument();
  });

  it('works for a recruiter without template values', async () => {
    replies[`get ${THREAD}`] = { data: { open: true, messages: [] } };
    replies['get /applications/message-templates'] = { status: 503 };
    show(<MessageThread applicationId="app-1" viewer="recruiter" other="Amira" />);
    expect(await screen.findByLabelText('Votre message')).toBeInTheDocument();
    expect(screen.queryByLabelText('Partir d’un modèle')).not.toBeInTheDocument();
  });
});

describe('assistant (FE-CHAT-01)', () => {
  const CHAT = '/ai/assistant/chat';

  it('answers about the offer on screen and keeps the history when closed', async () => {
    replies[`post ${CHAT}`] = { data: { reply: 'Il vous manque Kubernetes.', answered: true } };
    show(<AssistantChat />, `/candidate/jobs/${JOB}`);
    click('Assistant');
    expect(screen.getByText('Posez-moi une question sur cette offre ou sur votre profil.')).toBeInTheDocument();
    fireEvent.submit(screen.getByLabelText('Votre question').closest('form')!);
    expect(calls).toHaveLength(0);
    type('Votre question', ' Que me manque-t-il ? ');
    click('Envoyer');
    expect(screen.getByText('Que me manque-t-il ?')).toBeInTheDocument();
    expect(screen.getByText('…')).toBeInTheDocument();
    expect(await screen.findByText('Il vous manque Kubernetes.')).toBeInTheDocument();
    expect(sentBody(calls[0])).toEqual({ message: 'Que me manque-t-il ?', jobId: JOB });
    expect(screen.queryByText('…')).not.toBeInTheDocument();

    fireEvent.keyDown(screen.getByLabelText('Votre question'), { key: 'Escape' });
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
    click('Assistant');
    expect(screen.getByText('Il vous manque Kubernetes.')).toBeInTheDocument();
    click('Fermer');
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
  });

  it('sends no offer elsewhere, and answers with the error when the service is down', async () => {
    replies[`post ${CHAT}`] = { status: 503 };
    show(<AssistantChat />, '/candidate/profile');
    click('Assistant');
    expect(screen.getByText(/ouvrez une offre pour en parler/)).toBeInTheDocument();
    type('Votre question', 'Bonjour');
    click('Envoyer');
    expect(await screen.findByText('Ce service est momentanément indisponible.')).toBeInTheDocument();
    expect(sentBody(calls[0])).toEqual({ message: 'Bonjour' });
  });
});

describe('job alerts (FE-JOB-09)', () => {
  const alert = (overrides: Partial<JobAlert>): JobAlert => ({
    id: 'al1', name: null, keyword: 'java', location: 'Tunis', skills: ['Java', 'Docker'], contractType: 'CDI', experienceLevel: 'SENIOR',
    createdAt: '2026-10-01T09:00:00Z', ...overrides,
  });

  it('is not offered without a criterion', () => {
    show(<CreateAlertButton search={{}} ignored />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('saves the search and tells which filters are left out', async () => {
    show(<CreateAlertButton search={{ keyword: 'java', contractType: 'CDI' }} ignored />);
    click('Créer une alerte');
    expect(await screen.findByText('Alerte créée : java · CDI. Les autres filtres n’en font pas partie.')).toBeInTheDocument();
    expect(sentBody(sent('post', '/jobs/alerts')[0])).toEqual({ keyword: 'java', contractType: 'CDI' });
  });

  it('confirms a complete search, and shows the limit of 5 alerts', async () => {
    show(<CreateAlertButton search={{ location: 'Sfax' }} ignored={false} />);
    click('Créer une alerte');
    expect(await screen.findByText('Alerte créée : Sfax.')).toBeInTheDocument();
    replies['post /jobs/alerts'] = { status: 409, data: { message: 'Vous avez déjà 5 alertes.' } };
    click('Créer une alerte');
    expect(await screen.findByText('Vous avez déjà 5 alertes.')).toBeInTheDocument();
  });

  it('lists the alerts with their criteria and removes one', async () => {
    replies['get /jobs/alerts'] = { data: [alert({}), alert({ id: 'al2', name: 'Veille', skills: [], keyword: null })] };
    replies['delete /jobs/alerts/al2'] = { status: 503 };
    show(<JobAlertList />);
    expect(await screen.findByText(/^java · Java, Docker · Tunis · CDI · /)).toBeInTheDocument();
    click('Supprimer l’alerte Veille');
    expect(await screen.findByText('Ce service est momentanément indisponible.')).toBeInTheDocument();
    expect(screen.getByText('Veille')).toBeInTheDocument();
    replies['delete /jobs/alerts/al2'] = {};
    click('Supprimer l’alerte Veille');
    expect(await screen.findByText('Alerte supprimée.')).toBeInTheDocument();
    expect(screen.queryByText('Veille')).not.toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('explains an empty list, after a failed load', async () => {
    replies['get /jobs/alerts'] = { status: 503 };
    show(<JobAlertList />);
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    replies['get /jobs/alerts'] = { data: [] };
    fireEvent.click(retry);
    expect(await screen.findByText(/Aucune alerte\. Lancez une recherche/)).toBeInTheDocument();
  });
});

describe('referral (FE-APP-10)', () => {
  const REFER = '/applications/referrals';

  it('checks the email, then sends the invitation', async () => {
    show(<ReferralForm jobId="job-1" />);
    click('Coopter');
    type('Email de la personne', 'pas-un-email');
    click('Envoyer l’invitation');
    expect(await screen.findByText('Saisissez un email valide.')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    type('Email de la personne', ' ami@demo.tn ');
    type('Message', 'Pour toi !');
    click('Envoyer l’invitation');
    expect(await screen.findByText('Invitation à postuler envoyée à ami@demo.tn.')).toBeInTheDocument();
    expect(sentBody(sent('post', REFER)[0])).toEqual({ jobId: 'job-1', email: 'ami@demo.tn', message: 'Pour toi !' });
    click('Coopter');
    expect(screen.getByLabelText('Email de la personne')).toHaveValue('');
  });

  it('shows a refusal once, in the right place, and forgets it on Annuler', async () => {
    replies[`post ${REFER}`] = { status: 409, data: { message: 'Cette personne est déjà cooptée.' } };
    show(<ReferralForm jobId="job-1" />);
    click('Coopter');
    type('Email de la personne', 'ami@demo.tn');
    click('Envoyer l’invitation');
    expect(await screen.findByRole('alert')).toHaveTextContent('Cette personne est déjà cooptée.');
    replies[`post ${REFER}`] = { status: 400, data: { message: 'Requête invalide', fieldErrors: { email: 'Adresse refusée.' } } };
    click('Envoyer l’invitation');
    expect(await screen.findByText('Adresse refusée.')).toBeInTheDocument();
    expect(screen.queryByText('Requête invalide')).not.toBeInTheDocument();
    click('Annuler');
    click('Coopter');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('report an offer (FE-ADMIN-04)', () => {
  it('needs a reason, then confirms in place', async () => {
    show(<ReportJobForm jobId="job-1" />);
    click('Signaler cette offre');
    click('Envoyer le signalement');
    expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez un motif.');
    expect(calls).toHaveLength(0);
    type('Motif', 'SCAM');
    type('Précisions', 'Demande un virement.');
    click('Envoyer le signalement');
    expect(await screen.findByText('Merci, votre signalement est transmis à notre équipe.')).toBeInTheDocument();
    expect(sentBody(sent('post', '/jobs/job-1/reports')[0])).toEqual({ reason: 'SCAM', comment: 'Demande un virement.' });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows a refusal, forgotten on Annuler', async () => {
    replies['post /jobs/job-1/reports'] = { status: 409, data: { message: 'Vous avez déjà signalé cette offre.' } };
    show(<ReportJobForm jobId="job-1" />);
    click('Signaler cette offre');
    type('Motif', 'OTHER');
    click('Envoyer le signalement');
    expect(await screen.findByRole('alert')).toHaveTextContent('Vous avez déjà signalé cette offre.');
    expect(screen.getByRole('button', { name: 'Envoyer le signalement' })).toBeEnabled();
    click('Annuler');
    click('Signaler cette offre');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('progression plan (FE-REC-03)', () => {
  const PLAN = `get /ai/skill-gap/candidates/candidate-id/jobs/job-1/plan`;
  const plan = () => show(<ProgressionPlan candidateId="candidate-id" jobId="job-1" />);

  it('loads the goals on demand, with their priority and steps', async () => {
    replies[PLAN] = { status: 503 };
    plan();
    expect(calls).toHaveLength(0);
    click('Plan de progression');
    expect(await screen.findByRole('alert')).toHaveTextContent('momentanément indisponible');
    replies[PLAN] = {
      data: {
        goals: [
          { skill: 'Kubernetes', priority: 'HIGH', reason: 'Obligatoire.', steps: ['Suivre un cours', 'Déployer un projet'] },
          { skill: 'GraphQL', priority: 'LOW', reason: 'Souhaitée.', steps: [] },
        ],
      },
    };
    click('Plan de progression');
    const list = await screen.findByRole('list', { name: 'Plan de progression' });
    expect(list.children[0]).toHaveTextContent('Kubernetes Priorité haute');
    expect(within(list).getByText('Déployer un projet')).toBeInTheDocument();
    expect(list.children[1]).toHaveTextContent('GraphQL Priorité basse');
  });

  it('says when there is nothing to work on', async () => {
    replies[PLAN] = { data: { goals: [] } };
    plan();
    click('Plan de progression');
    await waitFor(() => expect(screen.getByText('Aucune compétence à travailler pour cette offre.')).toBeInTheDocument());
  });
});
