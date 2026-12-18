// Stand-in for ai-service's matching (§4.1) so the demo shows real explained scores.
// Weights mirror ai-service (scoring.py): skills 50 %, experience 30 %, education 20 %.
// AI-MATCH-05: weighted skills, candidate levels against the offer's minimum, mandatory cap at 49.

import { SKILL_LEVEL_LABEL } from '../../lib/jobForm';
import { SKILL_LEVEL_SCALE } from '../../lib/skills';
import type { CandidateProfile, ExperienceLevel, Job, MatchCriterion, MatchScore } from '../../types';

const LEVEL_YEARS: Record<ExperienceLevel, { min: number; max: number; label: string }> = {
  JUNIOR: { min: 0, max: 2, label: 'Junior (0 à 2 ans)' },
  INTERMEDIATE: { min: 2, max: 4, label: 'Confirmé (2 à 4 ans)' },
  SENIOR: { min: 3, max: 5, label: 'Senior (3 à 5 ans)' },
  LEAD: { min: 6, max: 40, label: 'Lead (6 ans et plus)' },
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();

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
const owns = (profile: CandidateProfile) => new Map(profile.skills.map((s) => [norm(s.name), s]));

/** Plafond du score quand une compétence obligatoire manque (AI-MATCH-05, ai-service MANDATORY_CAP). */
export const MANDATORY_CAP = 49;

export function missingSkills(profile: CandidateProfile, job: Job) {
  const have = owns(profile);
  return job.requiredSkills.map((s) => s.name).filter((s) => !have.has(norm(s)));
}

export function missingMandatorySkills(profile: CandidateProfile, job: Job) {
  const have = owns(profile);
  return job.requiredSkills.filter((s) => s.mandatory && !have.has(norm(s.name))).map((s) => s.name);
}

const plural = (n: number, word: string) => (n > 1 ? `${word}s` : word);

/**
 * AI-MATCH-05, mirrored from ai-service (rules_match.py): each skill of the offer counts by its weight;
 * owned at the expected level (or level unknown) = full credit, below the minimum = level / minimum
 * (BEGINNER 2, INTERMEDIATE 3, ADVANCED 4, EXPERT 5 on the 1..5 scale), missing = 0. Equal weights and
 * no level give the plain coverage, i.e. the score before AI-MATCH-05.
 */
function skillsCriterion(profile: CandidateProfile, job: Job): MatchCriterion {
  const have = owns(profile);
  const rows = job.requiredSkills.map((spec) => {
    const owned = have.get(norm(spec.name));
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
  return { label: 'Compétences techniques', weight: 0.5, contribution: round1(50 * ratio), explanation };
}

export function computeMatch(profile: CandidateProfile, job: Job): MatchScore {
  const criteria: MatchCriterion[] = [];

  // Skills — 50 %
  criteria.push(skillsCriterion(profile, job));

  // Experience — 30 %
  const years = yearsOfExperience(profile);
  const level = LEVEL_YEARS[job.experienceLevel];
  let ratio: number;
  if (years < level.min) ratio = level.min === 0 ? 1 : Math.max(0.15, years / level.min);
  else if (years > level.max) ratio = 0.9;
  else ratio = 1;
  const yearsLabel = years < 1 ? 'moins d’un an' : `${Math.floor(years)} an${Math.floor(years) > 1 ? 's' : ''}`;
  criteria.push({
    label: 'Expérience',
    weight: 0.3,
    contribution: round1(30 * ratio),
    explanation:
      `${yearsLabel[0].toUpperCase()}${yearsLabel.slice(1)} d’expérience pour un niveau ${level.label}.` +
      (ratio > 0.99 ? '' : years < level.min ? ' En dessous du niveau demandé.' : ' Profil plus expérimenté que demandé.'),
  });

  // Education — 20 %
  const best = [...profile.education].sort((a, b) => b.year - a.year)[0];
  let eduRatio = 0;
  let eduText = 'Aucune formation renseignée dans le profil.';
  if (best) {
    const d = norm(best.degree);
    eduRatio = /master|ingenieur|doctorat|mba/.test(d) ? 1 : /licence|bachelor/.test(d) ? 0.7 : 0.45;
    eduText = `${best.degree}, ${best.institution}, ${best.year}.` + (eduRatio === 1 ? ' Bac+5 ou équivalent.' : ' En dessous d’un bac+5.');
  }
  criteria.push({ label: 'Formation', weight: 0.2, contribution: round1(20 * eduRatio), explanation: eduText });

  const score = round1(criteria.reduce((sum, c) => sum + c.contribution, 0));
  const mandatory = missingMandatorySkills(profile, job);
  if (!mandatory.length) return { score, criteria };
  // AI-MATCH-05: a missing mandatory skill caps the global score.
  return { score: Math.min(score, MANDATORY_CAP), criteria, uncappedScore: score, cappedAt: MANDATORY_CAP, missingMandatorySkills: mandatory };
}
