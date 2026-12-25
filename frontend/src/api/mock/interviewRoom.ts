import { HttpError } from '../../lib/errors';
import { heldInApp, interviewState } from '../../lib/interview';
import type { InterviewRoomApi, RoomChatMessage } from '../interviewRoom';
import { findApplication } from './applications';
import { assertOwnsJob, db, delay, findJob, findProfile, requireRole } from './store';

const MINUTE = 60_000;
const chats = new Map<string, RoomChatMessage[]>();

function room(applicationId: string) {
  const account = requireRole('CANDIDATE', 'RECRUITER');
  const application = findApplication(applicationId);
  if (account.role === 'CANDIDATE' && application.candidateId !== account.id) throw new HttpError(403);
  if (account.role === 'RECRUITER') assertOwnsJob(account.id, application.jobId);
  const interview = application.interview;
  if (application.status !== 'INTERVIEW' || !interview?.scheduledAt || interviewState(interview) !== 'CONFIRMED') {
    throw new HttpError(409, 'Aucun entretien confirmé pour cette candidature');
  }
  if (!heldInApp(interview)) throw new HttpError(409, 'Cet entretien ne se déroule pas dans SmartRecruit');
  const start = Date.parse(interview.scheduledAt);
  const opensAt = start - 15 * MINUTE;
  const closesAt = start + (interview.durationMinutes + 60) * MINUTE;
  return { account, application, interview, opensAt, closesAt, open: Date.now() >= opensAt && Date.now() < closesAt };
}

/** Demo mode: one browser, so nobody else ever joins; the room, its hours and its chat behave like the real ones. */
export const mockInterviewRoomApi: InterviewRoomApi = {
  async info(applicationId) {
    await delay();
    const { application, interview, opensAt, closesAt, open } = room(applicationId);
    const profile = findProfile(application.candidateId);
    return {
      applicationId,
      jobId: application.jobId,
      candidateId: application.candidateId,
      jobTitle: findJob(application.jobId).title,
      candidateName: profile ? `${profile.firstName} ${profile.lastName}` : null,
      type: interview.type ?? null,
      scheduledAt: interview.scheduledAt!,
      durationMinutes: interview.durationMinutes,
      opensAt: new Date(opensAt).toISOString(),
      closesAt: new Date(closesAt).toISOString(),
      open,
    };
  },
  async join(applicationId) {
    await delay();
    if (!room(applicationId).open) throw new HttpError(409, 'La salle d’entretien n’est pas ouverte');
    return { peerId: crypto.randomUUID(), iceServers: [] };
  },
  async sync(applicationId, peerId, { media, chatCount }) {
    const { account, application, closesAt, open } = room(applicationId);
    if (!open) throw new HttpError(409, 'La salle d’entretien n’est pas ouverte');
    const candidate = account.role === 'CANDIDATE';
    const profile = findProfile(application.candidateId);
    const company = db.companies.find((c) => c.id === findJob(application.jobId).companyId);
    const displayName = candidate ? `${profile?.firstName ?? 'Candidat'} ${profile?.lastName ?? ''}`.trim() : (company?.name ?? 'Recruteur');
    const chat = chats.get(applicationId) ?? [];
    return {
      participants: [{ peerId, displayName, candidate, me: true, ...media }],
      signals: [],
      chat: chat.length === chatCount ? null : [...chat],
      closesAt: new Date(closesAt).toISOString(),
    };
  },
  async signal() {},
  async chat(applicationId, peerId, content) {
    const { account } = room(applicationId);
    const chat = chats.get(applicationId) ?? [];
    chat.push({ id: chat.length + 1, from: peerId, author: account.email, content: content.trim(), sentAt: new Date().toISOString() });
    chats.set(applicationId, chat);
  },
  async run() {
    throw new HttpError(503, 'Le code ne s’exécute pas en mode démonstration.');
  },
  async leave() {},
};
