import { HttpError } from '../../lib/errors';
import { heldInApp, interviewState } from '../../lib/interview';
import type { InterviewRoomApi, RoomCallApi, RoomChatMessage } from '../interviewRoom';
import { findApplication } from './applications';
import { assertOwnsJob, db, delay, findJob, findProfile, requireRole } from './store';

const MINUTE = 60_000;
/** Une salle ouvre un quart d'heure avant et ferme une heure après. */
export const roomHours = (scheduledAt: string, minutes: number) => {
  const start = Date.parse(scheduledAt);
  const opensAt = start - 15 * MINUTE;
  const closesAt = start + (minutes + 60) * MINUTE;
  return { opensAt, closesAt, open: Date.now() >= opensAt && Date.now() < closesAt };
};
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
  return { account, application, interview, ...roomHours(interview.scheduledAt, interview.durationMinutes) };
}

interface Guest {
  candidate: boolean;
  displayName: string;
  closesAt: number;
  open: boolean;
}

/** Demo mode: one browser, so nobody else ever joins; the room, its hours and its chat behave like the real ones. */
export const mockRoomCallApi = (guest: (roomId: string) => Guest): RoomCallApi => ({
  async join(roomId) {
    await delay();
    if (!guest(roomId).open) throw new HttpError(409, 'La salle d’entretien n’est pas ouverte');
    return { peerId: crypto.randomUUID(), iceServers: [] };
  },
  async sync(roomId, peerId, { media, chatCount }) {
    const { candidate, displayName, closesAt, open } = guest(roomId);
    if (!open) throw new HttpError(409, 'La salle d’entretien n’est pas ouverte');
    const chat = chats.get(roomId) ?? [];
    return {
      participants: [{ peerId, displayName, candidate, me: true, ...media }],
      signals: [],
      chat: chat.length === chatCount ? null : [...chat],
      closesAt: new Date(closesAt).toISOString(),
    };
  },
  async signal() {},
  async chat(roomId, peerId, content) {
    const { displayName } = guest(roomId);
    const chat = chats.get(roomId) ?? [];
    chat.push({ id: chat.length + 1, from: peerId, author: displayName, content: content.trim(), sentAt: new Date().toISOString() });
    chats.set(roomId, chat);
  },
  async run() {
    throw new HttpError(503, 'Le code ne s’exécute pas en mode démonstration.');
  },
  async leave() {},
});

function guest(applicationId: string): Guest {
  const { account, application, closesAt, open } = room(applicationId);
  const candidate = account.role === 'CANDIDATE';
  const profile = findProfile(application.candidateId);
  const company = db.companies.find((c) => c.id === findJob(application.jobId).companyId);
  const displayName = candidate ? `${profile?.firstName ?? 'Candidat'} ${profile?.lastName ?? ''}`.trim() : (company?.name ?? 'Recruteur');
  return { candidate, displayName, closesAt, open };
}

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
  ...mockRoomCallApi(guest),
};
