import { HttpError } from '../../lib/errors';
import { nameKey } from '../../lib/skills';
import { CV_TYPES } from '../candidates';
import type { CvImportsApi, ImportedProfile } from '../cvImports';
import { assertOwnsJob, clone, db, delay, findJob, now, recruiterCompany, requireRole, save, uuid } from './store';

type Stored = Omit<ImportedProfile, 'sameName' | 'score' | 'matchedSkills' | 'missingSkills'> & { companyId: string; size: number };

function myCompanyId() {
  const company = recruiterCompany(requireRole('RECRUITER').id);
  if (!company) throw new HttpError(403, 'Rattachez-vous d’abord à une entreprise.');
  return company.id;
}

const mine = (companyId: string): Stored[] => (db.importedCvs ?? []).filter((i) => i.companyId === companyId);

function present({ companyId, size: _size, ...stored }: Stored, jobId?: string): ImportedProfile {
  const wanted = jobId ? findJob(jobId).requiredSkills.map((s) => s.name) : [];
  const owned = new Set(stored.cv.skills.map(nameKey));
  const matchedSkills = wanted.filter((s) => owned.has(nameKey(s)));
  return clone({
    ...stored,
    sameName: mine(companyId).filter((i) => nameKey(i.fullName) === nameKey(stored.fullName)).length > 1,
    score: wanted.length ? Math.round((100 * matchedSkills.length) / wanted.length) : null,
    matchedSkills,
    missingSkills: wanted.filter((s) => !owned.has(nameKey(s))),
  });
}

const wordsOf = (fileName: string) =>
  fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[_\-.()]+/g, ' ')
    .replace(/\b(cv|final|v?\d+)\b/gi, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

/** The demo does not read the file: the name comes from its name, the skills from one of the offers, mostly those of the company. */
function fakeProfile(file: File, companyId: string) {
  const words = wordsOf(file.name);
  const seed = [...file.name].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  const jobs = db.jobs.filter((j) => j.requiredSkills.length && (seed % 4 === 0 || j.companyId === companyId));
  const job = jobs[seed % jobs.length];
  return {
    fullName: words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ') || 'Nom à compléter',
    email: words.length > 1 ? `${words.map(nameKey).join('.')}@exemple.tn` : null,
    phone: null,
    headline: job.title,
    cv: { skills: job.requiredSkills.slice(0, 3 + (seed % 5)).map((s) => s.name), experiences: [], education: [], languages: ['Français'] },
  };
}

export const mockCvImportsApi: CvImportsApi = {
  async list(jobId) {
    await delay();
    const companyId = myCompanyId();
    if (jobId) assertOwnsJob(requireRole('RECRUITER').id, jobId);
    const all = mine(companyId).map((i) => present(i, jobId));
    return all.sort((a, b) => (jobId ? (b.score ?? -1) - (a.score ?? -1) : b.importedAt.localeCompare(a.importedAt)));
  },

  async upload(file) {
    await delay(300);
    const companyId = myCompanyId();
    if (!CV_TYPES.includes(file.type)) throw new HttpError(422, 'Seuls les fichiers PDF, Word (.docx), PNG et JPG sont acceptés.');
    if (!file.size) throw new HttpError(422, 'Le fichier est vide.');
    const same = mine(companyId).find((i) => i.fileName === file.name && i.size === file.size);
    if (same) return { outcome: 'DUPLICATE', profile: present(same) };
    const read = fakeProfile(file, companyId);
    const known = read.email && mine(companyId).find((i) => i.email === read.email);
    const fresh = { fileName: file.name, size: file.size, importedAt: now() };
    const stored: Stored = known ? Object.assign(known, fresh, { cv: read.cv, headline: read.headline }) : { id: uuid(), companyId, ...read, ...fresh };
    if (!known) db.importedCvs = [...(db.importedCvs ?? []), stored];
    save();
    return { outcome: known ? 'UPDATED' : 'CREATED', profile: present(stored) };
  },

  async correct(id, contact) {
    await delay();
    const stored = mine(myCompanyId()).find((i) => i.id === id);
    if (!stored) throw new HttpError(404, 'Ce CV importé n’existe plus.');
    Object.assign(stored, contact);
    save();
    return present(stored);
  },

  async remove(id) {
    await delay();
    const companyId = myCompanyId();
    db.importedCvs = (db.importedCvs ?? []).filter((i) => i.id !== id || i.companyId !== companyId);
    save();
  },
};
