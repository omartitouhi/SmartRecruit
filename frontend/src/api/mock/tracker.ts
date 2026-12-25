// Stand-in for the tracker of application-service (BE-TRACK-01 to 03) and the offer reader of ai-service (AI-TRACK-01).
import { HttpError } from '../../lib/errors';
import type { ContractType, Job, WorkMode } from '../../types';
import type { Tracked, TrackedInput, TrackerApi } from '../tracker';
import { computeMatch, missingSkills } from './scoring';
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
      skills: known.filter((s) => words.includes(` ${s.toLowerCase()} `)), deadline: null,
    };
  },
  async list() {
    await delay();
    const candidateId = requireRole('CANDIDATE').id;
    return db.tracked
      .filter((t) => t.candidateId === candidateId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((t) => {
        const { description: _description, skills: _skills, coverLetter: _letter, notes, ...summary } = toTracked(t);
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
      id: uuid(), candidateId, status, statusHistory: [{ status, changedAt: stamp }], notes: [], events: [], coverLetter: null, createdAt: stamp, updatedAt: stamp,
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
