import type { CandidateProfile, EducationLevel, Job } from '../types';
import { EDUCATION_LABEL, type Tone } from './format';
import { languageKey, languageLevelShort, languageRank, nameKey } from './skills';

/** FE-JOB-20 — situation du candidat face à un prérequis ; UNKNOWN tant que son profil ne permet pas de trancher. */
export type PrerequisiteStatus = 'MET' | 'NOT_MET' | 'UNKNOWN';

export const PREREQUISITE_STATUS: Record<PrerequisiteStatus, { label: string; tone: Tone }> = {
  MET: { label: 'Atteint', tone: 'green' },
  NOT_MET: { label: 'Non atteint', tone: 'red' },
  UNKNOWN: { label: 'À confirmer', tone: 'yellow' },
};

export interface Prerequisite {
  key: string;
  /** « Anglais · B2 minimum » */
  label: string;
  status: PrerequisiteStatus;
  /** Ce que dit le profil du candidat. */
  own: string;
}

const EDUCATION_YEARS: Record<EducationLevel, number> = { BAC: 0, BAC_2: 2, BAC_3: 3, BAC_5: 5, BAC_8: 8 };

/** Mêmes familles de diplômes qu'ai-service (rules_match.py), en années après le bac. */
const DEGREES: [number, RegExp][] = [
  [8, /doctorat|\bphd\b/],
  [5, /master|ingenieur|\bmba\b/],
  [3, /licence|license|bachelor|maitrise/],
  [2, /\bbts\b|\bdut\b|\bdeug\b|technicien superieur/],
  [0, /baccalaureat|\bbac\b/],
];

/** Années après le bac d'un diplôme écrit librement (« Master Génie Logiciel » → 5), null si on ne le reconnaît pas. */
export function degreeYears(degree: string): number | null {
  const text = nameKey(degree);
  const explicit = /\bbac\s*\+\s*(\d)/.exec(text);
  if (explicit) return Number(explicit[1]);
  return DEGREES.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

function educationStatus(minimum: EducationLevel, profile: CandidateProfile | null): Pick<Prerequisite, 'status' | 'own'> {
  const education = profile?.education ?? [];
  if (!education.length) return { status: 'UNKNOWN', own: 'aucune formation dans votre profil' };
  const ranked = education
    .map((e) => ({ degree: e.degree, years: degreeYears(e.degree) }))
    .sort((a, b) => (b.years ?? -1) - (a.years ?? -1));
  const best = ranked[0];
  if (best.years !== null && best.years >= EDUCATION_YEARS[minimum]) return { status: 'MET', own: best.degree };
  // An unrecognised degree could be the one that qualifies.
  const unclear = ranked.find((r) => r.years === null);
  return unclear ? { status: 'UNKNOWN', own: unclear.degree } : { status: 'NOT_MET', own: best.degree };
}

/** Prérequis d'une offre (langues puis formation) comparés au profil ; liste vide si l'offre n'en a pas. */
export function prerequisites(job: Pick<Job, 'requiredLanguages' | 'minEducation'>, profile: CandidateProfile | null): Prerequisite[] {
  const spoken = profile?.languages ?? [];
  const languages = (job.requiredLanguages ?? []).map<Prerequisite>(({ language, minLevel }) => {
    const base = { key: `lang:${language}`, label: `${language} · ${languageLevelShort(minLevel)}${minLevel === 'NATIVE' ? '' : ' minimum'}` };
    const own = spoken.find((l) => languageKey(l.language) === languageKey(language));
    if (!own) {
      return spoken.length
        ? { ...base, status: 'NOT_MET', own: 'langue absente de votre profil' }
        : { ...base, status: 'UNKNOWN', own: 'aucune langue dans votre profil' };
    }
    if (!own.level) return { ...base, status: 'UNKNOWN', own: 'niveau non précisé' };
    return { ...base, status: languageRank(own.level) >= languageRank(minLevel) ? 'MET' : 'NOT_MET', own: languageLevelShort(own.level) };
  });
  if (!job.minEducation) return languages;
  return [
    ...languages,
    { key: 'education', label: `${EDUCATION_LABEL[job.minEducation]} minimum`, ...educationStatus(job.minEducation, profile) },
  ];
}
