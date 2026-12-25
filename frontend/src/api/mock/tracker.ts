// Stand-in for the tracker of application-service (BE-TRACK-01 to 09) and the help of ai-service (AI-TRACK-01 to 08).
import { HttpError } from '../../lib/errors';
import type { ContractType, Job, WorkMode } from '../../types';
import type { MessageKind, OfferWarning, SentDocument, Tracked, TrackedInput, TrackerApi } from '../tracker';
import { computeMatch, missingSkills } from './scoring';
import { skillNames } from '../../lib/skills';
import { clone, db, delay, findProfile, now, requireRole, save, today, uuid } from './store';

function mine(id: string) {
  const candidateId = requireRole('CANDIDATE').id;
  const found = db.tracked.find((t) => t.id === id && t.candidateId === candidateId);
  if (!found) throw new HttpError(404, 'Cette candidature suivie n’existe pas ou a été supprimée.');
  return found;
}

function profileWithCv() {
  const profile = findProfile(requireRole('CANDIDATE').id);
  if (profile?.cvAnalysisStatus !== 'DONE') throw new HttpError(422, 'Ajoutez votre CV à votre profil : il n’a pas encore été analysé.');
  return profile;
}

export function toTracked({ candidateId: _candidate, ...tracked }: Tracked & { candidateId: string }): Tracked {
  return clone(tracked);
}

function saved(tracked: Tracked & { candidateId: string }) {
  tracked.updatedAt = now();
  save();
  return toTracked(tracked);
}

function fill(tracked: Tracked, { status: _status, ...input }: TrackedInput) {
  if (!input.title.trim()) throw new HttpError(400, 'title : ne doit pas être vide');
  Object.assign(tracked, clone(input));
}

function dateTheApplication(tracked: Tracked) {
  if (!tracked.appliedOn && tracked.status !== 'TO_APPLY' && tracked.status !== 'WITHDRAWN') tracked.appliedOn = today();
}

/** Files stay in memory: they are gone after a reload. */
const files = new Map<string, Blob>();

// Two of the rules of ai-service, enough to show an alert in the demo.
const DOUBTS: [RegExp, Omit<OfferWarning, 'quote'>][] = [
  [/frais (?:de |d['’])?(?:dossier|inscription|formation)|western union/i,
    { code: 'PAYMENT', title: 'On vous demande de l’argent', advice: 'Un employeur ne fait jamais payer une candidature. N’envoyez rien.' }],
  [/@(?:gmail|yahoo|hotmail)\.|whatsapp|telegram/i,
    { code: 'CONTACT', title: 'Un contact qui ne permet pas d’identifier l’entreprise', advice: 'Cherchez le site et le numéro de l’entreprise vous-même, puis demandez-lui si l’offre existe.' }],
];

function warningsOf(text: string): OfferWarning[] {
  const lines = text.split(/\n|(?<=[.!?])\s/);
  return DOUBTS.flatMap(([pattern, warning]) => {
    const quote = lines.find((l) => pattern.test(l));
    return quote ? [{ ...warning, quote: quote.trim() }] : [];
  });
}

const MESSAGES: Record<MessageKind, (title: string) => [string, string]> = {
  FOLLOW_UP: (t) => [`Ma candidature : ${t}`, `Je vous ai adressé ma candidature pour le poste de ${t}. Ce poste m’intéresse toujours. Pourriez-vous me dire où en est le recrutement ?`],
  THANK_YOU: (t) => [`Merci pour notre échange : ${t}`, `Merci pour le temps que vous m’avez accordé au sujet du poste de ${t}. Cet échange a confirmé mon intérêt.`],
  NEGOTIATE: (t) => [`Votre proposition : ${t}`, `Merci pour votre proposition pour le poste de ${t}. Avant de vous répondre, j’aimerais échanger avec vous sur ses conditions.`],
  ACCEPT: (t) => [`J’accepte votre proposition : ${t}`, `J’ai le plaisir d’accepter votre proposition pour le poste de ${t}. Pourriez-vous m’envoyer le contrat ?`],
  DECLINE: (t) => [`Votre proposition : ${t}`, `Merci pour votre proposition pour le poste de ${t}. Après réflexion, j’ai décidé de ne pas y donner suite.`],
};

const yearly = (t: Tracked) => (t.receivedOffer?.monthlySalary ?? 0) * 12 + (t.receivedOffer?.yearlyBonus ?? 0);

const CONTRACTS: [ContractType, RegExp][] = [
  ['ALTERNANCE', /\balternan/i], ['STAGE', /\bstage|\bstagiaire|\bpfe\b/i], ['FREELANCE', /\bfreelance/i], ['CDD', /\bcdd\b/i], ['CDI', /\bcdi\b/i],
];
const MODES: [WorkMode, RegExp][] = [['HYBRID', /\bhybrid/i], ['REMOTE', /\bremote\b|télétravail|à distance/i], ['ON_SITE', /\bsur site\b|présentiel/i]];
const first = <T>(patterns: [T, RegExp][], text: string) => patterns.find(([, pattern]) => pattern.test(text))?.[0] ?? null;

const siteOf = (url: string | undefined) => {
  if (!url) return null;
  const host = new URL(url).hostname.replace(/^www\./, '');
  return { 'linkedin.com': 'LinkedIn', 'indeed.com': 'Indeed', 'keejob.com': 'Keejob', 'tanitjobs.com': 'TanitJobs' }[host] ?? host;
};

/** What the interview simulation needs to know of an offer of another site (AI-TRACK-02). */
export function trackedAsJob(id: string): Job {
  const { title, description, skills } = mine(id);
  return {
    ...clone(db.jobs[0]), id, title, description: description ?? '',
    requiredSkills: skills.map((name) => ({ name, mandatory: true, weight: 3, minLevel: null })),
  } as Job;
}

export const mockTrackerApi: TrackerApi = {
  // Simplified: labelled lines, then « Entreprise · Lieu » under the title, as copied from LinkedIn.
  async read({ url, text }) {
    await delay(900);
    requireRole('CANDIDATE');
    if (!text) throw new HttpError(422, 'La démo ne lit pas les autres sites. Copiez le texte de l’offre et collez-le ici.');
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const label = (names: string) => new RegExp(`^(?:${names})\\s*:\\s*(.+)$`, 'im').exec(text)?.[1].trim() ?? null;
    const [company, place] = (lines[1]?.includes('·') ? lines[1] : '').split('·').map((s) => s.trim());
    const known = [...new Set(db.jobs.flatMap((j) => j.requiredSkills.map((s) => s.name)))];
    const words = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}+#.]+/gu, ' ').replace(/\.(?= )/g, '')} `;
    return {
      title: label('poste|intitulé') ?? lines[0]?.slice(0, 200) ?? null,
      company: label('entreprise|société') ?? (company || null),
      location: label('lieu|localisation|ville') ?? (place?.replace(/\s*\([^)]*\)/, '') || null),
      contractType: first(CONTRACTS, text), workMode: first(MODES, text), salary: label('salaire|rémunération'),
      source: siteOf(url), url: url ?? null, description: text.trim(),
      skills: known.filter((s) => words.includes(` ${s.toLowerCase()} `)), deadline: null, warnings: warningsOf(text),
    };
  },
  async list() {
    await delay();
    const candidateId = requireRole('CANDIDATE').id;
    return db.tracked
      .filter((t) => t.candidateId === candidateId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((t) => {
        const { description: _description, skills: _skills, coverLetter: _letter, adaptedCv: _cv, contacts: _contacts, documents: _documents, notes, ...summary } = toTracked(t);
        return { ...summary, notesCount: notes.length };
      });
  },
  async get(id) {
    await delay();
    return toTracked(mine(id));
  },
  async create(input) {
    await delay();
    const candidateId = requireRole('CANDIDATE').id;
    const status = input.status ?? 'TO_APPLY';
    const stamp = now();
    const tracked = {
      id: uuid(), candidateId, status, statusHistory: [{ status, changedAt: stamp }], notes: [], events: [], coverLetter: null, adaptedCv: null, receivedOffer: null,
      contacts: [], documents: [], createdAt: stamp, updatedAt: stamp,
    } as unknown as Tracked & { candidateId: string };
    fill(tracked, input);
    dateTheApplication(tracked);
    db.tracked.push(tracked);
    return saved(tracked);
  },
  async update(id, input) {
    await delay();
    const tracked = mine(id);
    fill(tracked, input);
    return saved(tracked);
  },
  async move(id, status) {
    await delay();
    const tracked = mine(id);
    if (tracked.status !== status) {
      tracked.status = status;
      tracked.statusHistory.push({ status, changedAt: now() });
      dateTheApplication(tracked);
    }
    return saved(tracked);
  },
  async remove(id) {
    await delay();
    const tracked = mine(id);
    db.tracked = db.tracked.filter((t) => t !== tracked);
    save();
  },
  async match(id) {
    await delay(500);
    const profile = profileWithCv();
    const job = trackedAsJob(id);
    return { match: computeMatch(profile, job), missingSkills: missingSkills(profile, job) };
  },
  async draftLetter(id) {
    await delay(900);
    const profile = profileWithCv();
    const { title, requiredSkills } = trackedAsJob(id);
    const missing = missingSkills(profile, trackedAsJob(id));
    const matchedSkills = requiredSkills.map((s) => s.name).filter((name) => !missing.includes(name)).slice(0, 5);
    const letter = [
      'Madame, Monsieur,',
      `Je vous adresse ma candidature au poste de ${title}.`,
      ...(matchedSkills.length ? [`Votre offre demande ${matchedSkills.join(', ')} : ces compétences figurent dans mon parcours.`] : []),
      'Un entretien me permettrait de vous présenter mon parcours et ma motivation.',
      'Je vous prie d’agréer, Madame, Monsieur, mes salutations distinguées.',
    ].join('\n\n');
    return { letter, matchedSkills, engine: 'rules' };
  },
  async saveLetter(id, text) {
    await delay();
    const tracked = mine(id);
    tracked.coverLetter = text.trim() || null;
    return saved(tracked);
  },
  async adaptCv(id) {
    await delay(900);
    const { headline, about, skills } = profileWithCv();
    const wanted = mine(id).skills.map((s) => s.toLowerCase());
    const names = skillNames(skills);
    const useful = names.filter((s) => wanted.includes(s.toLowerCase()));
    return {
      headline: headline ?? null, skills: [...useful, ...names.filter((s) => !useful.includes(s))],
      about: [about, useful.length ? `Compétences utiles pour ce poste : ${useful.join(', ')}.` : ''].filter(Boolean).join(' '),
      missingSkills: mine(id).skills.filter((s) => !names.some((n) => n.toLowerCase() === s.toLowerCase())),
    };
  },
  async warnings(id) {
    await delay();
    return warningsOf(mine(id).description ?? '');
  },
  async draftMessage(id, kind, contactId) {
    await delay(700);
    const tracked = mine(id);
    const contact = tracked.contacts.find((c) => c.id === contactId);
    const profile = findProfile(requireRole('CANDIDATE').id);
    const [subject, text] = MESSAGES[kind](tracked.title);
    return { subject, body: [contact ? `Bonjour ${contact.name},` : 'Madame, Monsieur,', text, 'Cordialement,', [profile?.firstName, profile?.lastName].filter(Boolean).join(' ')].filter(Boolean).join('\n\n') };
  },
  async negotiation(id) {
    await delay(500);
    const tracked = mine(id);
    const offer = tracked.receivedOffer;
    if (!offer) throw new HttpError(422, 'Notez d’abord ce que l’employeur propose.');
    const best = db.tracked.filter((t) => t !== tracked && t.candidateId === tracked.candidateId && t.status === 'OFFER' && t.receivedOffer).sort((a, b) => yearly(b) - yearly(a))[0];
    return [
      ...(best && offer.monthlySalary && yearly(best) > yearly(tracked)
        ? [`${best.company ?? best.title} vous propose ${(yearly(best) - yearly(tracked)).toLocaleString('fr-FR')} DT de plus par an, primes comprises. Vous pouvez dire que vous avez une meilleure proposition, sans nommer l’entreprise.`] : []),
      ...(tracked.skills.length > 1 ? [`L’offre demande ${tracked.skills.slice(0, 3).join(', ')} : montrez avec un exemple précis que vous serez utile vite.`] : []),
      ...(offer.yearlyBonus ? [] : ['Aucune prime n’est notée : si le salaire ne bouge pas, demandez une prime annuelle ou une révision après six mois.']),
    ];
  },
  async saveCv(id, cv) {
    await delay();
    const tracked = mine(id);
    tracked.adaptedCv = clone(cv);
    return saved(tracked);
  },
  async saveOffer(id, offer) {
    await delay();
    const tracked = mine(id);
    tracked.receivedOffer = Object.values(offer).some((v) => v !== null) ? clone(offer) : null;
    return saved(tracked);
  },
  async addContact(id, contact) {
    await delay();
    const tracked = mine(id);
    tracked.contacts = [...tracked.contacts, { ...contact, id: uuid() }];
    return saved(tracked);
  },
  async editContact(id, contactId, contact) {
    await delay();
    const tracked = mine(id);
    if (!tracked.contacts.some((c) => c.id === contactId)) throw new HttpError(404, 'Contact introuvable');
    tracked.contacts = tracked.contacts.map((c) => (c.id === contactId ? { ...contact, id: contactId } : c));
    return saved(tracked);
  },
  async deleteContact(id, contactId) {
    await delay();
    const tracked = mine(id);
    tracked.contacts = tracked.contacts.filter((c) => c.id !== contactId);
    return saved(tracked);
  },
  async addDocument(id, type, file) {
    await delay();
    const tracked = mine(id);
    if (!['application/pdf', 'image/png', 'image/jpeg'].includes(file.type)) throw new HttpError(400, 'Envoyez un fichier PDF, JPG ou PNG');
    const document: SentDocument = { id: uuid(), type, name: file.name, contentType: file.type, text: null, addedAt: now() };
    // Comme le serveur : les octets et le type vérifié, pas l'objet choisi dans la page.
    files.set(document.id, new Blob([await file.arrayBuffer()], { type: document.contentType }));
    tracked.documents = [...tracked.documents, document];
    return saved(tracked);
  },
  async addLetterCopy(id) {
    await delay();
    const tracked = mine(id);
    if (!tracked.coverLetter) throw new HttpError(409, 'Enregistrez d’abord votre lettre.');
    tracked.documents = [...tracked.documents, { id: uuid(), type: 'COVER_LETTER', name: 'Lettre de motivation', contentType: 'text/plain', text: tracked.coverLetter, addedAt: now() }];
    return saved(tracked);
  },
  async downloadDocument(id, documentId) {
    await delay();
    const file = mine(id).documents.some((d) => d.id === documentId) && files.get(documentId);
    if (!file) throw new HttpError(404, 'La démo ne garde pas les fichiers après un rechargement de la page.');
    return file;
  },
  async deleteDocument(id, documentId) {
    await delay();
    const tracked = mine(id);
    tracked.documents = tracked.documents.filter((d) => d.id !== documentId);
    files.delete(documentId);
    return saved(tracked);
  },
  async addNote(id, text) {
    await delay();
    const tracked = mine(id);
    const stamp = now();
    tracked.notes.push({ id: uuid(), text, createdAt: stamp, updatedAt: stamp });
    return saved(tracked);
  },
  async editNote(id, noteId, text) {
    await delay();
    const tracked = mine(id);
    const note = tracked.notes.find((n) => n.id === noteId);
    if (!note) throw new HttpError(404, 'Note introuvable');
    Object.assign(note, { text, updatedAt: now() });
    return saved(tracked);
  },
  async deleteNote(id, noteId) {
    await delay();
    const tracked = mine(id);
    tracked.notes = tracked.notes.filter((n) => n.id !== noteId);
    return saved(tracked);
  },
  async addEvent(id, event) {
    await delay();
    const tracked = mine(id);
    tracked.events = [...tracked.events, { ...event, id: uuid() }].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return saved(tracked);
  },
  async editEvent(id, eventId, event) {
    await delay();
    const tracked = mine(id);
    if (!tracked.events.some((e) => e.id === eventId)) throw new HttpError(404, 'Date introuvable');
    tracked.events = tracked.events.map((e) => (e.id === eventId ? { ...event, id: eventId } : e)).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return saved(tracked);
  },
  async deleteEvent(id, eventId) {
    await delay();
    const tracked = mine(id);
    tracked.events = tracked.events.filter((e) => e.id !== eventId);
    return saved(tracked);
  },
};
