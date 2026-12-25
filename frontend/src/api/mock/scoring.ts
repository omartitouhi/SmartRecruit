// Stand-in for ai-service's matching (§4.1) so the demo shows real explained scores.
// Weights mirror ai-service (scoring.py): skills 50 %, experience 30 %, education 20 %, or 45/25/15/15 with languages
// when the offer asks for at least one language (AI-MATCH-06).
// AI-MATCH-05: weighted skills, candidate levels against the offer's minimum, mandatory cap at 49.

import { SKILL_LEVEL_LABEL } from '../../lib/jobForm';
import { EDUCATION_LABEL } from '../../lib/format';
import { degreeYears } from '../../lib/prerequisites';
import { languageKey, languageLevelShort, languageRank, nameKey, SKILL_LEVEL_SCALE } from '../../lib/skills';
import type { CandidateProfile, EducationLevel, ExperienceLevel, Job, JobLanguage, MatchCriterion, MatchScore } from '../../types';

const LEVEL_YEARS: Record<ExperienceLevel, { min: number; max: number; label: string }> = {
  JUNIOR: { min: 0, max: 2, label: 'Junior (0 à 2 ans)' },
  INTERMEDIATE: { min: 2, max: 4, label: 'Confirmé (2 à 4 ans)' },
  SENIOR: { min: 3, max: 5, label: 'Senior (3 à 5 ans)' },
  LEAD: { min: 6, max: 40, label: 'Lead (6 ans et plus)' },
};

/** Weights in points out of 100; three criteria without a required language, four with. */
const BASE_WEIGHTS = { skills: 50, experience: 30, education: 20, languages: 0 };
const LANGUAGE_WEIGHTS = { skills: 45, experience: 25, education: 15, languages: 15 };

const round1 = (n: number) => Math.round(n * 10) / 10;

function yearsOfExperience(profile: CandidateProfile, today = new Date()) {
  let months = 0;
  for (const exp of profile.experiences) {
    const [sy, sm] = exp.startDate.split('-').map(Number);
    const end = exp.endDate ? exp.endDate.split('-').map(Number) : [today.getFullYear(), today.getMonth() + 1];
    months += Math.max(0, (end[0] - sy) * 12 + (end[1] - sm));
  }
  return months / 12;
}

function list(items: string[]) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`;
}

/** Same comparison key as ai-service's skill_key, simplified: case, accents and surrounding spaces. */
const owns = (profile: CandidateProfile) => new Map(profile.skills.map((s) => [nameKey(s.name), s]));

/** Plafond du score quand une compétence obligatoire manque (AI-MATCH-05, ai-service MANDATORY_CAP). */
export const MANDATORY_CAP = 49;

export function missingSkills(profile: CandidateProfile, job: Job) {
  const have = owns(profile);
  return job.requiredSkills.map((s) => s.name).filter((s) => !have.has(nameKey(s)));
}

export function missingMandatorySkills(profile: CandidateProfile, job: Job) {
  const have = owns(profile);
  return job.requiredSkills.filter((s) => s.mandatory && !have.has(nameKey(s.name))).map((s) => s.name);
}

const plural = (n: number, word: string) => (n > 1 ? `${word}s` : word);

/**
 * AI-MATCH-05, mirrored from ai-service (rules_match.py): each skill of the offer counts by its weight;
 * owned at the expected level (or level unknown) = full credit, below the minimum = level / minimum
 * (BEGINNER 2, INTERMEDIATE 3, ADVANCED 4, EXPERT 5 on the 1..5 scale), missing = 0. Equal weights and
 * no level give the plain coverage, i.e. the score before AI-MATCH-05.
 */
function skillsCriterion(profile: CandidateProfile, job: Job, weight: number): MatchCriterion {
  const have = owns(profile);
  const rows = job.requiredSkills.map((spec) => {
    const owned = have.get(nameKey(spec.name));
    const level = owned?.level ? SKILL_LEVEL_SCALE[owned.level] : null;
    const min = spec.minLevel ?? null;
    const credit = !owned ? 0 : min === null || level === null || level >= min ? 1 : level / min;
    return { spec, owned: Boolean(owned), level, min, credit };
  });
  const total = rows.reduce((sum, r) => sum + r.spec.weight, 0) || 1;
  const ratio = rows.reduce((sum, r) => sum + r.spec.weight * r.credit, 0) / total;
  const covered = rows.filter((r) => r.owned).map((r) => r.spec.name);
  const mandatory = rows.filter((r) => !r.owned && r.spec.mandatory).map((r) => r.spec.name);
  const optional = rows.filter((r) => !r.owned && !r.spec.mandatory).map((r) => r.spec.name);
  const below = rows
    .filter((r) => r.owned && r.credit < 1)
    .map((r) => `${r.spec.name} (${SKILL_LEVEL_LABEL[r.level ?? 1].toLowerCase()}, attendu ${SKILL_LEVEL_LABEL[r.min ?? 1].toLowerCase()})`);
  let explanation =
    `${covered.length} des ${rows.length} compétences requises sont dans le profil` +
    (covered.length ? ` (${covered.slice(0, 6).join(', ')}${covered.length > 6 ? '…' : ''})` : '') +
    ', pondérées selon leur importance.';
  if (mandatory.length) explanation += ` ${plural(mandatory.length, 'Obligatoire')} ${plural(mandatory.length, 'manquante')} : ${list(mandatory)}.`;
  if (optional.length) explanation += ` ${plural(optional.length, 'Souhaitée')} ${plural(optional.length, 'manquante')} : ${list(optional)}.`;
  if (below.length) explanation += ` Niveau inférieur au minimum : ${below.join(', ')}.`;
  return { label: 'Compétences techniques', weight: weight / 100, contribution: round1(weight * ratio), explanation };
}

/**
 * AI-MATCH-06: each required language counts the same; spoken at the minimum level (or level unknown, like a skill
 * « à confirmer ») = full credit, below = prorata of the CEFR scale, absent from the profile = 0.
 */
function languagesCriterion(profile: CandidateProfile, required: JobLanguage[], weight: number): MatchCriterion {
  const rows = required.map(({ language, minLevel }) => {
    const spoken = profile.languages.find((l) => languageKey(l.language) === languageKey(language));
    const wanted = languageRank(minLevel) + 1;
    const level = spoken?.level ? languageRank(spoken.level) + 1 : null;
    const credit = !spoken ? 0 : level === null || level >= wanted ? 1 : level / wanted;
    const own = !spoken ? 'absente du profil' : spoken.level ? languageLevelShort(spoken.level) : 'niveau à confirmer';
    return { credit, text: `${language} : ${own} (demandé : ${languageLevelShort(minLevel)})` };
  });
  if (!profile.languages.length) return notEvaluated('Langues', 'aucune langue n’est renseignée dans le profil.');
  const ratio = rows.reduce((sum, r) => sum + r.credit, 0) / rows.length;
  return {
    label: 'Langues',
    weight: weight / 100,
    contribution: round1(weight * ratio),
    explanation: `${rows.map((r) => r.text).join(' ; ')}.`,
  };
}

/** A criterion without data has no weight: the score is spread over the others (AI-MATCH-03). */
const notEvaluated = (label: string, reason: string): MatchCriterion => ({
  label,
  weight: 0,
  contribution: 0,
  explanation: `Données insuffisantes : ${reason}`,
});

function spreadWeights(criteria: MatchCriterion[]): MatchCriterion[] {
  const total = criteria.reduce((sum, c) => sum + c.weight, 0);
  if (total > 0.999) return criteria;
  return criteria.map((c) => ({
    ...c,
    weight: Math.round((c.weight / total) * 10_000) / 10_000,
    contribution: round1(c.contribution / total),
  }));
}

const EDUCATION_RANKS: Record<EducationLevel, number> = { BAC: 1, BAC_2: 2, BAC_3: 3, BAC_5: 5, BAC_8: 8 };

/** Best degree of the candidate against the minimum of the offer, pro rata below it (AI-MATCH-06). */
function minimumEducationCriterion(profile: CandidateProfile, minimum: EducationLevel, weight: number): MatchCriterion {
  const asked = EDUCATION_LABEL[minimum];
  const best = profile.education
    .flatMap(({ degree }) => {
      const years = degreeYears(degree);
      return years === null ? [] : [{ degree, rank: Math.max(1, years) }];
    })
    .sort((a, b) => b.rank - a.rank)[0];
  if (!best) return notEvaluated('Formation', `niveau de diplôme non identifiable, à confirmer (minimum demandé : ${asked}).`);
  const ratio = Math.min(1, best.rank / EDUCATION_RANKS[minimum]);
  return {
    label: 'Formation',
    weight: weight / 100,
    contribution: round1(weight * ratio),
    explanation: `Diplôme le plus élevé : ${best.degree}, ${ratio === 1 ? 'conforme' : 'inférieur'} au minimum demandé : ${asked}.`,
  };
}

function plainEducationCriterion(profile: CandidateProfile, weight: number): MatchCriterion {
  const best = [...profile.education].sort((a, b) => b.year - a.year)[0];
  let eduRatio = 0;
  let eduText = 'Aucune formation renseignée dans le profil.';
  if (best) {
    const d = nameKey(best.degree);
    eduRatio = /master|ingenieur|doctorat|mba/.test(d) ? 1 : /licence|bachelor/.test(d) ? 0.7 : 0.45;
    eduText = `${best.degree}, ${best.institution}, ${best.year}.` + (eduRatio === 1 ? ' Bac+5 ou équivalent.' : ' En dessous d’un bac+5.');
  }
  return { label: 'Formation', weight: weight / 100, contribution: round1(weight * eduRatio), explanation: eduText };
}

export function computeMatch(profile: CandidateProfile, job: Job): MatchScore {
  let criteria: MatchCriterion[] = [];
  const languages = job.requiredLanguages ?? [];
  const weights = languages.length ? LANGUAGE_WEIGHTS : BASE_WEIGHTS;

  criteria.push(skillsCriterion(profile, job, weights.skills));

  const years = yearsOfExperience(profile);
  const level = LEVEL_YEARS[job.experienceLevel];
  let ratio: number;
  if (years < level.min) ratio = level.min === 0 ? 1 : Math.max(0.15, years / level.min);
  else if (years > level.max) ratio = 0.9;
  else ratio = 1;
  const yearsLabel = years < 1 ? 'moins d’un an' : `${Math.floor(years)} an${Math.floor(years) > 1 ? 's' : ''}`;
  criteria.push({
    label: 'Expérience',
    weight: weights.experience / 100,
    contribution: round1(weights.experience * ratio),
    explanation:
      `${yearsLabel[0].toUpperCase()}${yearsLabel.slice(1)} d’expérience pour un niveau ${level.label}.` +
      (ratio > 0.99 ? '' : years < level.min ? ' En dessous du niveau demandé.' : ' Profil plus expérimenté que demandé.'),
  });

  if (job.minEducation) criteria.push(minimumEducationCriterion(profile, job.minEducation, weights.education));
  else criteria.push(plainEducationCriterion(profile, weights.education));
  if (languages.length) criteria.push(languagesCriterion(profile, languages, weights.languages));
  criteria = spreadWeights(criteria);

  const score = Math.min(100, round1(criteria.reduce((sum, c) => sum + c.contribution, 0)));
  const mandatory = missingMandatorySkills(profile, job);
  const traced = { engine: 'rules' as const, computedAt: new Date().toISOString() };
  if (!mandatory.length) return { score, criteria, ...traced };
  // AI-MATCH-05: a missing mandatory skill caps the global score.
  return { score: Math.min(score, MANDATORY_CAP), criteria, uncappedScore: score, cappedAt: MANDATORY_CAP, missingMandatorySkills: mandatory, ...traced };
}
