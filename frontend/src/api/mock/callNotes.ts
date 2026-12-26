import { HttpError } from '../../lib/errors';
import type { CallNotesApi, CallNotesState, MyCallNotes } from '../callNotes';
import { findApplication } from './applications';
import type { StoredCallNotes } from './seed';
import { assertOwnsJob, clone, db, delay, requireRole, save } from './store';

const all = () => (db.callNotes ??= []);
const find = (applicationId: string) => {
  const notes = all().find((n) => n.applicationId === applicationId);
  if (!notes) throw new HttpError(404, 'Aucune note de l’IA pour cet entretien');
  return notes;
};

function participant(applicationId: string) {
  const account = requireRole('CANDIDATE', 'RECRUITER');
  const application = findApplication(applicationId);
  if (account.role === 'CANDIDATE' && application.candidateId !== account.id) throw new HttpError(403);
  if (account.role === 'RECRUITER') assertOwnsJob(account.id, application.jobId);
  return account;
}

/** The demo has no transcription: an interview already noted can be read, a new one cannot be noted. */
function stateOf(applicationId: string): CallNotesState {
  const notes = all().find((n) => n.applicationId === applicationId);
  return {
    available: false,
    status: notes?.status ?? null,
    agreedAt: notes?.agreedAt ?? null,
    rounds: notes?.passages.length ? [notes.round] : [],
    retentionDays: 180,
  };
}

/** Also in the data export of the candidate. */
export const callNotesOf = (candidateId: string): MyCallNotes[] =>
  all()
    .filter((n) => n.candidateId === candidateId)
    .map(({ applicationId, round, jobTitle, status, agreedAt, deleteAfter, passages, draft }: StoredCallNotes) =>
      clone({ applicationId, round, jobTitle, status, agreedAt, deleteAfter, passages, points: draft?.points ?? [] }),
    );

export function forgetCallNotes(candidateId: string) {
  db.callNotes = all().filter((n) => n.candidateId !== candidateId);
}

const noTranscription = () => new HttpError(503, 'La transcription n’est pas installée en mode démonstration.');

export const mockCallNotesApi: CallNotesApi = {
  async state(applicationId) {
    await delay();
    participant(applicationId);
    return stateOf(applicationId);
  },
  async request(applicationId) {
    await delay();
    participant(applicationId);
    throw noTranscription();
  },
  async answer(applicationId, agreed) {
    await delay();
    participant(applicationId);
    find(applicationId).status = agreed ? 'AGREED' : 'REFUSED';
    save();
    return stateOf(applicationId);
  },
  async stop(applicationId) {
    await delay();
    const { role } = participant(applicationId);
    find(applicationId).status = role === 'CANDIDATE' ? 'REFUSED' : 'STOPPED';
    save();
    return stateOf(applicationId);
  },
  async addPassage() {
    throw noTranscription();
  },
  async ofApplication(applicationId) {
    await delay();
    requireRole('RECRUITER');
    participant(applicationId);
    return clone({ ...find(applicationId), current: true, draftPending: false, outdated: false });
  },
  async prepareDraft(applicationId) {
    await delay();
    requireRole('RECRUITER');
    participant(applicationId);
    find(applicationId);
  },
  async mine() {
    await delay();
    return callNotesOf(requireRole('CANDIDATE').id);
  },
  async erase(applicationId) {
    await delay();
    requireRole('CANDIDATE');
    participant(applicationId);
    Object.assign(find(applicationId), { status: 'ERASED', passages: [], draft: null });
    save();
  },
};
