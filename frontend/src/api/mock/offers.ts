import { HttpError } from '../../lib/errors';
import { fillLetter, isOver, termsDraft } from '../../lib/offers';
import type { ChecklistItem, MyOfferLetter, OfferEvent, OfferEventType, OfferLetterStatus, Onboarding, OnboardingItem, TeamOfferLetter } from '../../types';
import { isOwner } from '../companies';
import type { OffersApi } from '../offers';
import type { MockDb } from './seed';
import { audit, clone, dataUrlToBlob, db, delay, findJob, findProfile, now, recruiterCompany, requireRole, save, today, toDataUrl, uuid } from './store';

type Stored = MockDb['offerLetters'][number];

/** Same list as OnboardingTemplate.STANDARD. */
const STANDARD: ChecklistItem[] = (
  [
    ['DOCUMENT', 'Pièce d’identité', 'Carte d’identité ou passeport en cours de validité.', -7],
    ['DOCUMENT', 'Relevé d’identité bancaire', 'Pour le versement du salaire.', -7],
    ['DOCUMENT', 'Diplôme le plus élevé', null, -7],
    ['TASK', 'Préparer le poste de travail', 'Ordinateur, badge et place.', -3],
    ['TASK', 'Créer les comptes et les accès', null, -1],
    ['TASK', 'Accueillir et présenter l’équipe', null, 0],
  ] as const
).map(([kind, title, description, dueDays]) => ({ kind, title, description, dueDays, forCandidate: kind === 'DOCUMENT', assigneeId: null }));

const invalid = (message: string) => new HttpError(400, message);
const conflict = (message: string) => new HttpError(409, message);

function myCompany() {
  const account = requireRole('RECRUITER');
  const company = recruiterCompany(account.id);
  if (!company) throw new HttpError(403, 'Rejoignez d’abord une entreprise');
  return { account, company, owner: isOwner(company, account.id) };
}

function teamLetter(id: string) {
  const mine = myCompany();
  const letter = db.offerLetters.find((l) => l.id === id);
  if (!letter) throw new HttpError(404, 'Proposition introuvable');
  if (letter.companyId !== mine.company.id) throw new HttpError(403);
  return { ...mine, letter };
}

function candidateLetter(id: string) {
  const account = requireRole('CANDIDATE');
  const letter = db.offerLetters.find((l) => l.id === id && l.candidateId === account.id && l.sent);
  if (!letter) throw new HttpError(404, 'Proposition introuvable');
  return letter;
}

const expired = (letter: Stored) => ['SENT', 'NEGOTIATING'].includes(letter.status) && letter.sent!.terms.answerBy < today();

const toTeam = ({ companyId: _company, ...letter }: Stored): TeamOfferLetter => clone({ ...letter, expired: expired(letter as Stored) });

const INTERNAL: OfferEventType[] = ['SUBMITTED', 'APPROVED', 'RETURNED'];

export function toMine(letter: Stored): MyOfferLetter {
  const { terms, text, revision, at, companyName, signatory } = letter.sent!;
  const { id, applicationId, jobId, signedAt, signerName, documentHash } = letter;
  return clone({
    id, applicationId, jobId, signedAt, signerName, documentHash, revision, terms, text, companyName, signatory,
    status: letter.status === 'DRAFT' || letter.status === 'PENDING_APPROVAL' ? 'REVISING' : letter.status,
    expired: expired(letter),
    sentAt: at,
    history: letter.history.filter((e) => !INTERNAL.includes(e.type)).map((e) => ({ ...e, actorId: null })),
  });
}

function step(letter: Stored, status: OfferLetterStatus, type: OfferEventType, actorId: string, extra: Partial<OfferEvent> = {}) {
  letter.status = status;
  letter.updatedAt = now();
  letter.history.push({ type, at: letter.updatedAt, actorId, revision: letter.revision, message: null, salary: null, startDate: null, ...extra });
}

const nameOf = (candidateId: string) => {
  const profile = findProfile(candidateId);
  return profile ? `${profile.firstName} ${profile.lastName}` : 'Candidat';
};

function send(letter: Stored, by: string) {
  const company = db.companies.find((c) => c.id === letter.companyId)!;
  const names = { candidate: nameOf(letter.candidateId), company: company.name };
  const { text, missing } = fillLetter(letter.content, termsDraft(letter.terms), names);
  if (missing.length) throw invalid(`Champ inconnu ou non renseigné dans la lettre : ${missing[0]}`);
  if (letter.terms.answerBy < today()) throw conflict('La date limite de réponse est passée : changez-la');
  const profile = db.recruiterProfiles.find((p) => p.id === by);
  letter.sent = {
    revision: letter.revision,
    terms: clone(letter.terms),
    text,
    at: now(),
    by,
    signatory: profile ? `${profile.firstName} ${profile.lastName}` : company.name,
    companyName: company.name,
    candidateName: names.candidate,
  };
  step(letter, 'SENT', 'SENT', by);
  audit('OFFER_LETTER_SENT', 'APPLICATION', letter.applicationId, by);
}

const requireRevision = (current: number, read: number) => {
  if (current !== read) throw conflict('La proposition a changé depuis votre lecture : rechargez la page');
};

function requireAnswerable(letter: Stored, revision: number) {
  if (letter.status === 'DRAFT' || letter.status === 'PENDING_APPROVAL') throw conflict('L’entreprise prépare une nouvelle version de sa proposition');
  if (letter.status !== 'SENT' && letter.status !== 'NEGOTIATING') throw conflict('Vous avez déjà répondu à cette proposition');
  requireRevision(letter.sent!.revision, revision);
  if (expired(letter)) throw conflict('Le délai de réponse est dépassé : écrivez à l’entreprise');
}

const checklistOf = (companyId: string) => db.onboardingTemplates[companyId] ?? STANDARD;

const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

function openArrival(letter: Stored) {
  const { terms } = letter.sent!;
  db.onboardings.push({
    id: letter.id,
    applicationId: letter.applicationId,
    jobId: letter.jobId,
    companyId: letter.companyId,
    candidateId: letter.candidateId,
    responsibleId: letter.createdBy,
    jobTitle: terms.jobTitle,
    startDate: terms.startDate,
    items: checklistOf(letter.companyId).map(({ kind, title, description, forCandidate, assigneeId, dueDays }) =>
      newItem({ kind, title, description, assigneeId: forCandidate ? null : (assigneeId ?? letter.createdBy), dueOn: addDays(terms.startDate, dueDays) }),
    ),
  });
}

const newItem = (item: Pick<OnboardingItem, 'kind' | 'title' | 'description' | 'assigneeId' | 'dueOn'>): OnboardingItem => ({
  ...item,
  id: uuid(),
  forCandidate: item.assigneeId === null,
  status: 'TODO',
  comment: null,
  fileName: null,
  fileSize: null,
  completedAt: null,
});

type StoredArrival = MockDb['onboardings'][number];

function toArrival({ companyId: _company, ...arrival }: StoredArrival, canReadDocuments: boolean, items = arrival.items): Onboarding {
  return clone({ ...arrival, canReadDocuments, items: [...items].sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.title.localeCompare(b.title)) });
}

export const arrivalsOf = (candidateId: string) =>
  db.onboardings.filter((o) => o.candidateId === candidateId).map((o) => toArrival(o, true, o.items.filter((i) => i.forCandidate)));

function itemFor(itemId: string, documents = false) {
  const account = requireRole('CANDIDATE', 'RECRUITER');
  const arrival = db.onboardings.find((o) => o.items.some((i) => i.id === itemId));
  const item = arrival?.items.find((i) => i.id === itemId);
  if (!arrival || !item) throw new HttpError(404, 'Élément introuvable');
  if (account.role === 'CANDIDATE') {
    if (arrival.candidateId !== account.id || !item.forCandidate) throw new HttpError(404, 'Élément introuvable');
  } else {
    const { company, owner } = myCompany();
    if (company.id !== arrival.companyId) throw new HttpError(403);
    if (documents && !owner && arrival.responsibleId !== account.id) throw new HttpError(403);
  }
  return { account, arrival, item };
}

/** A one-page PDF is enough for the demo ; the server writes the real document. */
function demoPdf(letter: Stored) {
  const lines = letter.sent!.text.split('\n').flatMap((line) => line.match(/.{1,88}(\s|$)|.{1,88}/g) ?? ['']);
  lines.push('', letter.signerName ? `Signée par ${letter.signerName} (démonstration)` : 'Copie non signée');
  const text = lines.map((l) => `(${l.trim().replace(/[’]/g, "'").replace(/[^\x20-\xff]/g, ' ').replace(/[\\()]/g, '\\$&')}) '`).join('\n');
  const stream = `BT /F1 11 Tf 16 TL 60 790 Td\n${text}\nET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  const body = `%PDF-1.4\n${objects.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj`).join('\n')}\ntrailer << /Root 1 0 R /Size 6 >>\n%%EOF`;
  return new Blob([Uint8Array.from(body, (c) => c.charCodeAt(0))], { type: 'application/pdf' });
}

export const mockOffersApi: OffersApi = {
  async templates() {
    await delay();
    const { company } = myCompany();
    return db.offerTemplates
      .filter((t) => t.companyId === company.id)
      .map(({ companyId: _company, ...t }) => clone(t))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  async saveTemplate({ id, name, content }) {
    await delay();
    const { company } = myCompany();
    if (!name.trim() || !content.trim()) throw invalid('Le nom et la lettre sont obligatoires');
    const fields = { name: name.trim(), content: content.trim(), updatedAt: now() };
    let template = db.offerTemplates.find((t) => t.id === id && t.companyId === company.id);
    if (id && !template) throw new HttpError(404, 'Modèle introuvable');
    if (template) Object.assign(template, fields);
    else db.offerTemplates.push((template = { id: uuid(), companyId: company.id, ...fields }));
    save();
    const { companyId: _company, ...saved } = template;
    return clone(saved);
  },
  async removeTemplate(id) {
    await delay();
    const { company } = myCompany();
    db.offerTemplates = db.offerTemplates.filter((t) => t.id !== id || t.companyId !== company.id);
    save();
  },
  async letters(applicationId) {
    await delay();
    const company = recruiterCompany(requireRole('RECRUITER').id);
    return db.offerLetters
      .filter((l) => l.companyId === company?.id && (!applicationId || l.applicationId === applicationId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(toTeam);
  },
  async create(applicationId, { terms, content }) {
    await delay();
    const { account, company } = myCompany();
    const application = db.applications.find((a) => a.id === applicationId);
    if (!application) throw new HttpError(404, 'Candidature introuvable');
    if (findJob(application.jobId).companyId !== company.id) throw new HttpError(403);
    if (application.status !== 'ACCEPTED') throw conflict('Acceptez d’abord la candidature');
    if (db.offerLetters.some((l) => l.applicationId === applicationId && !isOver(l.status))) {
      throw conflict('Une proposition est déjà en cours pour cette candidature');
    }
    const letter: Stored = {
      id: uuid(), applicationId, jobId: application.jobId, companyId: company.id, candidateId: application.candidateId,
      status: 'DRAFT', expired: false, revision: 1, terms: clone(terms), content: content.trim(), sent: null, history: [],
      createdBy: account.id, createdAt: now(), updatedAt: now(), signedAt: null, signerName: null, documentHash: null,
    };
    db.offerLetters.push(letter);
    save();
    return toTeam(letter);
  },
  async edit(id, { terms, content }) {
    await delay();
    const { letter } = teamLetter(id);
    if (!['DRAFT', 'PENDING_APPROVAL', 'SENT', 'NEGOTIATING'].includes(letter.status)) throw conflict('Cette proposition ne peut plus être modifiée');
    Object.assign(letter, { terms: clone(terms), content: content.trim(), revision: letter.revision + 1, status: 'DRAFT', updatedAt: now() });
    save();
    return toTeam(letter);
  },
  async remove(id) {
    await delay();
    const { letter } = teamLetter(id);
    if (letter.sent) throw conflict('Le candidat a déjà reçu cette proposition : retirez-la');
    db.offerLetters = db.offerLetters.filter((l) => l !== letter);
    save();
  },
  async submit(id, revision) {
    await delay();
    const { account, owner, letter } = teamLetter(id);
    if (letter.status !== 'DRAFT') throw conflict('Seul un brouillon peut être envoyé');
    requireRevision(letter.revision, revision);
    if (owner) send(letter, account.id);
    else step(letter, 'PENDING_APPROVAL', 'SUBMITTED', account.id);
    save();
    return toTeam(letter);
  },
  async approve(id, revision, approved, message) {
    await delay();
    const { account, owner, letter } = teamLetter(id);
    if (!owner) throw new HttpError(403, 'Seul un propriétaire de l’entreprise peut valider une proposition');
    if (letter.status !== 'PENDING_APPROVAL') throw conflict('Cette proposition n’attend pas de validation');
    requireRevision(letter.revision, revision);
    if (!approved && !message?.trim()) throw invalid('Dites ce qui est à corriger');
    step(letter, approved ? 'SENT' : 'DRAFT', approved ? 'APPROVED' : 'RETURNED', account.id, { message: message?.trim() || null });
    if (approved) send(letter, account.id);
    save();
    return toTeam(letter);
  },
  async reply(id, message) {
    await delay();
    const { account, letter } = teamLetter(id);
    if (letter.status !== 'NEGOTIATING') throw conflict('Le candidat ne négocie pas cette proposition');
    step(letter, 'SENT', 'MAINTAINED', account.id, { message: message.trim() });
    save();
    return toTeam(letter);
  },
  async withdraw(id, message) {
    await delay();
    const { account, letter } = teamLetter(id);
    if (!letter.sent) throw conflict('Le candidat n’a pas reçu cette proposition : supprimez-la');
    if (letter.status === 'SIGNED' || isOver(letter.status)) throw conflict('Cette proposition est terminée');
    step(letter, 'WITHDRAWN', 'WITHDRAWN', account.id, { message: message.trim() });
    audit('OFFER_LETTER_WITHDRAWN', 'APPLICATION', letter.applicationId, account.id);
    save();
    return toTeam(letter);
  },

  async mine() {
    await delay();
    const account = requireRole('CANDIDATE');
    return db.offerLetters.filter((l) => l.candidateId === account.id && l.sent).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(toMine);
  },
  async accept(id, revision) {
    await delay();
    const letter = candidateLetter(id);
    requireAnswerable(letter, revision);
    step(letter, 'ACCEPTED', 'ACCEPTED', letter.candidateId);
    audit('OFFER_LETTER_ACCEPTED', 'APPLICATION', letter.applicationId, letter.candidateId);
    save();
    return toMine(letter);
  },
  async decline(id, message) {
    await delay();
    const letter = candidateLetter(id);
    if (letter.status === 'SIGNED' || isOver(letter.status)) throw conflict('Cette proposition est terminée');
    step(letter, 'DECLINED', 'DECLINED', letter.candidateId, { message: message.trim() || null });
    audit('OFFER_LETTER_DECLINED', 'APPLICATION', letter.applicationId, letter.candidateId);
    save();
    return toMine(letter);
  },
  async negotiate(id, revision, { message, salary, startDate }) {
    await delay();
    const letter = candidateLetter(id);
    requireAnswerable(letter, revision);
    if (!message.trim()) throw invalid('Expliquez votre demande');
    step(letter, 'NEGOTIATING', 'NEGOTIATED', letter.candidateId, { message: message.trim(), salary, startDate });
    audit('OFFER_LETTER_NEGOTIATED', 'APPLICATION', letter.applicationId, letter.candidateId);
    save();
    return toMine(letter);
  },
  async sign(id, revision, fullName) {
    await delay();
    const letter = candidateLetter(id);
    if (letter.status !== 'ACCEPTED') throw conflict('Acceptez la proposition avant de la signer');
    requireRevision(letter.sent!.revision, revision);
    if (fullName.trim().length < 3) throw invalid('Saisissez votre nom complet');
    step(letter, 'SIGNED', 'SIGNED', letter.candidateId);
    Object.assign(letter, { signedAt: now(), signerName: fullName.trim(), documentHash: 'd'.repeat(64) });
    openArrival(letter);
    audit('OFFER_LETTER_SIGNED', 'APPLICATION', letter.applicationId, letter.candidateId);
    save();
    return toMine(letter);
  },
  async pdf(id) {
    await delay();
    const letter = requireRole('CANDIDATE', 'RECRUITER').role === 'CANDIDATE' ? candidateLetter(id) : teamLetter(id).letter;
    if (!letter.sent) throw conflict('Cette proposition n’a pas encore été envoyée');
    return demoPdf(letter);
  },

  async checklist() {
    await delay();
    return clone(checklistOf(myCompany().company.id));
  },
  async saveChecklist(items) {
    await delay();
    const { company, owner } = myCompany();
    if (!owner) throw new HttpError(403, 'Seul un propriétaire de l’entreprise peut changer la liste d’arrivée');
    if (items.some((i) => !i.title.trim())) throw invalid('Le titre est obligatoire');
    db.onboardingTemplates[company.id] = items.map((i) => {
      const forCandidate = i.forCandidate || i.kind === 'DOCUMENT';
      return { ...clone(i), title: i.title.trim(), forCandidate, assigneeId: forCandidate ? null : i.assigneeId };
    });
    save();
    return clone(db.onboardingTemplates[company.id]);
  },
  async onboardings(applicationId) {
    await delay();
    const account = requireRole('RECRUITER');
    const company = recruiterCompany(account.id);
    return db.onboardings
      .filter((o) => o.companyId === company?.id && (!applicationId || o.applicationId === applicationId))
      .map((o) => toArrival(o, isOwner(company!, account.id) || o.responsibleId === account.id));
  },
  async myOnboardings() {
    await delay();
    return arrivalsOf(requireRole('CANDIDATE').id);
  },
  async addItem(onboardingId, request) {
    await delay();
    const { account, company } = myCompany();
    const arrival = db.onboardings.find((o) => o.id === onboardingId && o.companyId === company.id);
    if (!arrival) throw new HttpError(404, 'Arrivée introuvable');
    if (!request.title.trim()) throw invalid('Le titre est obligatoire');
    const forCandidate = request.forCandidate || request.kind === 'DOCUMENT';
    const { kind, title, description, dueOn, assigneeId } = request;
    const item = newItem({ kind, title: title.trim(), description, dueOn, assigneeId: forCandidate ? null : (assigneeId ?? account.id) });
    arrival.items.push(item);
    save();
    return clone(item);
  },
  async removeItem(itemId) {
    await delay();
    const { arrival } = itemFor(itemId);
    arrival.items = arrival.items.filter((i) => i.id !== itemId);
    delete db.hiringFiles[itemId];
    save();
  },
  async complete(itemId, done) {
    await delay();
    const { account, item } = itemFor(itemId);
    if (item.kind !== 'TASK' || item.forCandidate !== (account.role === 'CANDIDATE')) throw conflict('C’est au candidat de le faire');
    Object.assign(item, { status: done ? 'DONE' : 'TODO', completedAt: done ? now() : null });
    save();
    return clone(item);
  },
  async upload(itemId, file) {
    await delay();
    const { item } = itemFor(itemId);
    if (item.kind !== 'DOCUMENT' || item.status === 'DONE') throw conflict('Ce document est déjà accepté');
    db.hiringFiles[itemId] = await toDataUrl(file);
    Object.assign(item, { status: 'SUBMITTED', comment: null, fileName: file.name, fileSize: file.size });
    save();
    return clone(item);
  },
  async download(itemId) {
    await delay();
    const { account, arrival } = itemFor(itemId, true);
    if (!db.hiringFiles[itemId]) throw new HttpError(404, 'Document introuvable');
    if (account.role === 'RECRUITER') audit('HIRING_DOCUMENT_VIEWED', 'APPLICATION', arrival.applicationId, account.id);
    return dataUrlToBlob(db.hiringFiles[itemId]);
  },
  async review(itemId, accepted, comment) {
    await delay();
    requireRole('RECRUITER');
    const { item } = itemFor(itemId, true);
    if (item.status !== 'SUBMITTED') throw conflict('Aucun document n’attend de vérification ici');
    if (!accepted && !comment?.trim()) throw invalid('Dites pourquoi le document est à renvoyer');
    if (accepted) Object.assign(item, { status: 'DONE', completedAt: now() });
    else {
      Object.assign(item, { status: 'TODO', comment: comment!.trim(), fileName: null, fileSize: null });
      delete db.hiringFiles[itemId];
    }
    save();
    return clone(item);
  },
};
