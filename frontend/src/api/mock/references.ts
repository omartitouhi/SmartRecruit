import { HttpError } from '../../lib/errors';
import type { MyReference, MyReferenceRequest, ReferencesApi, ReferenceStatus, TeamReferences } from '../references';
import { findApplication } from './applications';
import type { StoredReference } from './seed';
import { assertOwnsJob, clone, db, delay, findProfile, now, recruiterCompany, requireRole, save, uuid } from './store';

const DAY = 86_400_000;
const MAX_REFERENCES = 5;
const requests = () => (db.referenceRequests ??= []);
const references = () => (db.references ??= []);

const status = (r: StoredReference): ReferenceStatus =>
  r.answeredAt ? 'ANSWERED' : r.refused ? 'REFUSED' : Date.parse(r.sentAt) + 14 * DAY > Date.now() ? 'WAITING' : 'EXPIRED';

const forCandidate = ({ id, name, email, relation, workedAt, sentAt, ...r }: StoredReference): MyReference => ({
  id, name, email, relation, workedAt, sentAt, status: status({ id, name, email, relation, workedAt, sentAt, ...r }),
});

function team(applicationId: string): TeamReferences {
  const request = requests().find((r) => r.applicationId === applicationId);
  return clone({
    wanted: request?.wanted ?? null,
    requestedAt: request?.requestedAt ?? null,
    references: references()
      .filter((r) => r.applicationId === applicationId)
      .map((r) => ({ ...forCandidate(r), answeredAt: r.answeredAt, answer: r.answer })),
  });
}

function ofCompany(applicationId: string) {
  const application = findApplication(applicationId);
  const recruiter = requireRole('RECRUITER');
  assertOwnsJob(recruiter.id, application.jobId);
  return { application, recruiter };
}

function requireUseful(applicationId: string) {
  if (!['INTERVIEW', 'ACCEPTED'].includes(findApplication(applicationId).status)) {
    throw new HttpError(409, 'Les références se demandent à partir de l’entretien.');
  }
}

function askedToMe(applicationId: string) {
  const { id } = requireRole('CANDIDATE');
  if (!requests().some((r) => r.applicationId === applicationId && r.candidateId === id)) {
    throw new HttpError(404, 'Aucune référence demandée pour cette candidature.');
  }
}

function unanswered(applicationId: string, referenceId: string) {
  const found = references().find((r) => r.id === referenceId && r.applicationId === applicationId);
  if (!found) throw new HttpError(404, 'Référence introuvable.');
  if (found.answeredAt || found.refused) throw new HttpError(409, 'Cette personne a déjà répondu.');
  return found;
}

/** The demo sends no email: the id of the reference stands for the token of the link. */
function open(token: string) {
  const found = references().find((r) => r.id === token);
  if (!found || status(found) !== 'WAITING') {
    throw new HttpError(404, 'Ce lien n’est plus valable : la réponse est déjà donnée, ou n’est plus attendue.');
  }
  return found;
}

/** What the candidate gave, also in their data export. */
export const referencesOf = (candidateId: string): MyReferenceRequest[] =>
  requests()
    .filter((r) => r.candidateId === candidateId)
    .map(({ candidateId: _candidate, ...request }) => ({
      ...clone(request),
      references: references().filter((r) => r.applicationId === request.applicationId).map(forCandidate),
    }));

export function forgetReferences(candidateId: string) {
  const gone = new Set(requests().filter((r) => r.candidateId === candidateId).map((r) => r.applicationId));
  db.referenceRequests = requests().filter((r) => !gone.has(r.applicationId));
  db.references = references().filter((r) => !gone.has(r.applicationId));
}

export const mockReferencesApi: ReferencesApi = {
  async ofApplication(applicationId) {
    await delay();
    ofCompany(applicationId);
    return team(applicationId);
  },

  async ask(applicationId, wanted) {
    await delay();
    const { application, recruiter } = ofCompany(applicationId);
    requireUseful(applicationId);
    const known = requests().find((r) => r.applicationId === applicationId);
    if (known) known.wanted = wanted;
    else {
      requests().push({
        applicationId, candidateId: application.candidateId, companyName: recruiterCompany(recruiter.id)?.name ?? 'L’entreprise', wanted, requestedAt: now(),
      });
    }
    save();
    return team(applicationId);
  },

  async mine() {
    await delay();
    return referencesOf(requireRole('CANDIDATE').id);
  },

  async add(applicationId, referee) {
    await delay();
    askedToMe(applicationId);
    requireUseful(applicationId);
    const email = referee.email.trim().toLowerCase();
    if (email === requireRole('CANDIDATE').email) throw new HttpError(400, 'Indiquez l’e-mail d’une autre personne que vous.');
    const given = references().filter((r) => r.applicationId === applicationId);
    if (given.some((r) => r.email === email)) throw new HttpError(409, 'Vous avez déjà donné cette adresse.');
    if (given.length >= MAX_REFERENCES) throw new HttpError(409, `${MAX_REFERENCES} références au plus par candidature.`);
    const added: StoredReference = {
      ...referee, email, id: uuid(), applicationId, sentAt: now(), answeredAt: null, refused: false, answer: null,
    };
    references().push(added);
    save();
    return forCandidate(added);
  },

  async remind(applicationId, referenceId) {
    await delay();
    askedToMe(applicationId);
    const reference = unanswered(applicationId, referenceId);
    if (Date.parse(reference.sentAt) > Date.now() - 2 * DAY) throw new HttpError(409, 'Laissez deux jours à cette personne avant de la relancer.');
    reference.sentAt = now();
    save();
    return forCandidate(reference);
  },

  async remove(applicationId, referenceId) {
    await delay();
    askedToMe(applicationId);
    const reference = unanswered(applicationId, referenceId);
    db.references = references().filter((r) => r !== reference);
    save();
  },

  async form(token) {
    await delay();
    const reference = open(token);
    const application = findApplication(reference.applicationId);
    const profile = findProfile(application.candidateId);
    return {
      refereeName: reference.name,
      candidateName: profile ? `${profile.firstName} ${profile.lastName}` : 'Un candidat',
      companyName: requests().find((r) => r.applicationId === reference.applicationId)?.companyName ?? null,
      jobTitle: db.jobs.find((j) => j.id === application.jobId)?.title ?? null,
      relation: reference.relation,
      workedAt: reference.workedAt,
      expiresAt: new Date(Date.parse(reference.sentAt) + 14 * DAY).toISOString(),
    };
  },

  async answer(token, answer) {
    await delay();
    Object.assign(open(token), { answeredAt: now(), answer: clone(answer) });
    save();
  },

  async refuse(token) {
    await delay();
    open(token).refused = true;
    save();
  },
};
