import { HttpError } from '../../lib/errors';
import { nameKey } from '../../lib/skills';
import type { Job } from '../../types';
import type { CareerApi, CareerPath } from '../career';
import { learningSteps } from './coaching';
import { clone, db, delay, findProfile, now, requireRole, save } from './store';

const IGNORED = new Set('a au aux chez d de des du en et f h l la le les m ou par pour sur un une junior confirme senior lead stage stagiaire alternance'.split(' '));

const words = (title: string) =>
  nameKey(title)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[·.]\s?(e|se|euse|rice|trice|ne)(?![a-z])|\((e|se|euse|rice|trice|ne)\)/g, '')
    .split(/[^a-z0-9+#]+/)
    .filter((w) => w && !IGNORED.has(w));

/** The most requested skills first, each counted once per offer. */
function demand(jobs: Job[]) {
  const counts = new Map<string, { name: string; offers: number }>();
  jobs.forEach((job) =>
    job.requiredSkills.forEach(({ name }) => {
      const seen = counts.get(nameKey(name)) ?? { name, offers: 0 };
      counts.set(nameKey(name), { ...seen, offers: seen.offers + 1 });
    }),
  );
  return [...counts.values()].sort((a, b) => b.offers - a.offers || a.name.localeCompare(b.name)).slice(0, 12);
}

const share = (skills: { offers: number; owned: boolean }[]) => {
  const total = skills.reduce((sum, s) => sum + s.offers, 0);
  return total ? Math.round((100 * skills.filter((s) => s.owned).reduce((sum, s) => sum + s.offers, 0)) / total) : 0;
};

const ownedBy = (candidateId: string) => {
  const profile = findProfile(candidateId);
  return new Set(profile?.cvUrl ? profile.skills.map((s) => nameKey(s.name)) : []);
};

const analysed = () => db.jobs.filter((j) => j.status !== 'DRAFT' && j.requiredSkills.length);

function view(candidateId: string): CareerPath | null {
  const stored = db.careerPaths?.[candidateId];
  if (!stored) return null;
  const owned = ownedBy(candidateId);
  const skills = stored.skills.map((s) => {
    const part = s.offers / stored.offers;
    return {
      ...s,
      steps: learningSteps(s.name),
      priority: part >= 0.5 ? ('HIGH' as const) : part >= 0.25 ? ('MEDIUM' as const) : ('LOW' as const),
      inCv: owned.has(nameKey(s.name)),
    };
  });
  return clone({ ...stored, skills, readiness: share(skills.map((s) => ({ offers: s.offers, owned: s.inCv || s.done.every(Boolean) }))) });
}

function store(candidateId: string, path: { title: string; offers: number; skills: { name: string; offers: number; done: boolean[] }[] }) {
  db.careerPaths = { ...db.careerPaths, [candidateId]: { ...path, updatedAt: now() } };
  save();
  return view(candidateId) as CareerPath;
}

export const mockCareerApi: CareerApi = {
  async mine() {
    await delay();
    return view(requireRole('CANDIDATE').id);
  },

  async targets() {
    await delay();
    const owned = ownedBy(requireRole('CANDIDATE').id);
    if (!owned.size) return [];
    const groups = new Map<string, Job[]>();
    analysed().forEach((job) => {
      const key = [...new Set(words(job.title))].sort().join(' ');
      if (key) groups.set(key, [...(groups.get(key) ?? []), job]);
    });
    return [...groups.values()]
      .map((jobs) => ({
        title: jobs[0].title,
        offers: jobs.length,
        match: share(demand(jobs).map((s) => ({ offers: s.offers, owned: owned.has(nameKey(s.name)) }))),
      }))
      .sort((a, b) => b.match - a.match || b.offers - a.offers || a.title.localeCompare(b.title))
      .slice(0, 8);
  },

  async choose(title) {
    await delay(400);
    const { id } = requireRole('CANDIDATE');
    const wanted = words(title);
    const jobs = analysed().filter((job) => wanted.length && wanted.every((w) => words(job.title).includes(w)));
    if (!jobs.length) {
      throw new HttpError(404, 'Aucune offre ne correspond à ce métier. Essayez un intitulé plus court, par exemple « Développeur Java ».');
    }
    const before = new Map(db.careerPaths?.[id]?.skills.map((s) => [nameKey(s.name), s.done]));
    return store(id, {
      title: title.trim(),
      offers: jobs.length,
      skills: demand(jobs).map((s) => ({ ...s, done: before.get(nameKey(s.name)) ?? [false, false, false] })),
    });
  },

  async markStep(skill, step, done) {
    await delay();
    const { id } = requireRole('CANDIDATE');
    const stored = db.careerPaths?.[id];
    if (!stored?.skills.some((s) => s.name === skill)) {
      throw new HttpError(404, 'Cette compétence ne fait plus partie de votre parcours : rechargez la page.');
    }
    return store(id, { ...stored, skills: stored.skills.map((s) => (s.name === skill ? { ...s, done: s.done.map((d, i) => (i === step ? done : d)) } : s)) });
  },

  async remove() {
    await delay();
    delete db.careerPaths?.[requireRole('CANDIDATE').id];
    save();
  },
};
