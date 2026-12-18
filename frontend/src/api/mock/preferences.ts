// Stand-in for ai-service's preferences.py (AI-REC-05): the candidate's preferences exclude or penalise
// recommended offers. Same rules and texts as ai-service, so the demo matches the real behaviour.

import type { CandidatePreferences, ContractType, Job, WorkMode } from '../../types';

export const SALARY_THRESHOLD = 0.8;
export const SALARY_PENALTY = 0.6;
export const RELOCATION_PENALTY = 0.85;

const CONTRACT: Record<ContractType, string> = { CDI: 'CDI', CDD: 'CDD', STAGE: 'stage', ALTERNANCE: 'alternance', FREELANCE: 'freelance' };
const MODE: Record<WorkMode, string> = { ON_SITE: 'sur site', HYBRID: 'hybride', REMOTE: 'télétravail' };

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^0-9a-z+#]/g, '');

const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export interface PreferenceVerdict {
  excluded: boolean;
  factor: number;
  notes: string[];
}

const hasPreferences = (p: CandidatePreferences | undefined): p is CandidatePreferences =>
  Boolean(p && (p.contractTypes.length || p.expectedSalary || p.remote.length || p.locations.length));

/** null when the candidate has no preference: recommendations unchanged. */
export function judgeOffer(preferences: CandidatePreferences | undefined, job: Job): PreferenceVerdict | null {
  if (!hasPreferences(preferences)) return null;
  const p = preferences;
  const cities = p.locations.map(normalize).filter(Boolean);
  const place = normalize(job.location);
  const cityOk = cities.some((c) => place.includes(c) || c.includes(place));
  const outside = cities.length > 0 && Boolean(job.location) && job.workMode !== 'REMOTE' && !cityOk;

  if (p.contractTypes.length && !p.contractTypes.includes(job.contractType)) return { excluded: true, factor: 0, notes: [] };
  if (p.remote.length && !p.remote.includes(job.workMode)) return { excluded: true, factor: 0, notes: [] };
  if (outside && !p.willingToRelocate) return { excluded: true, factor: 0, notes: [] };

  let factor = 1;
  const notes: string[] = [];
  const offered = job.salaryMax ?? job.salaryMin ?? null;
  if (p.expectedSalary && offered !== null && offered < SALARY_THRESHOLD * p.expectedSalary) {
    factor *= SALARY_PENALTY;
    notes.push(
      `Salaire proposé (jusqu'à ${thousands(offered)} TND) inférieur de plus de 20 % à vos attentes (${thousands(p.expectedSalary)} TND)`,
    );
  }
  if (outside) {
    factor *= RELOCATION_PENALTY;
    notes.push(`Poste à ${job.location}, hors de vos villes (mobilité acceptée)`);
  }
  if (!notes.length) {
    const matched: string[] = [];
    if (p.contractTypes.length) matched.push(CONTRACT[job.contractType]);
    if (p.remote.length) matched.push(MODE[job.workMode]);
    if (cities.length && cityOk) matched.push(job.location);
    if (p.expectedSalary && offered !== null) matched.push('salaire attendu');
    if (matched.length) notes.push(`Correspond à vos critères : ${matched.join(', ')}`);
  }
  return { excluded: false, factor, notes };
}
