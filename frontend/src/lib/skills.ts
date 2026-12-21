import type { CandidateLanguage, CandidateSkill, LanguageLevel, SkillLevel } from '../types';

/** BE-USER-10 — niveaux d'une compétence du profil, du plus faible au plus fort. */
export const SKILL_LEVELS: SkillLevel[] = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'EXPERT'];

export const SKILL_LEVEL_TEXT: Record<SkillLevel, string> = {
  BEGINNER: 'Débutant',
  INTERMEDIATE: 'Intermédiaire',
  ADVANCED: 'Avancé',
  EXPERT: 'Expert',
};

/**
 * Correspondance avec l'échelle 1..5 du niveau minimum des offres (AI-MATCH-05, ai-service rules_match.py) :
 * 1 notions, 2 débutant, 3 intermédiaire, 4 avancé, 5 expert.
 */
export const SKILL_LEVEL_SCALE: Record<SkillLevel, number> = { BEGINNER: 2, INTERMEDIATE: 3, ADVANCED: 4, EXPERT: 5 };

/** BE-USER-11 — niveaux CECRL, puis langue maternelle. */
export const LANGUAGE_LEVELS: LanguageLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'NATIVE'];

export const LANGUAGE_LEVEL_TEXT: Record<LanguageLevel, string> = {
  A1: 'A1 · Découverte',
  A2: 'A2 · Élémentaire',
  B1: 'B1 · Seuil',
  B2: 'B2 · Avancé',
  C1: 'C1 · Autonome',
  C2: 'C2 · Maîtrise',
  NATIVE: 'Langue maternelle',
};

/** Suggestions de saisie ; le texte reste libre. */
export const COMMON_LANGUAGES = ['Français', 'Anglais', 'Arabe', 'Allemand', 'Italien', 'Espagnol'];

/** Clé de comparaison d'un nom de compétence ou de langue : sans casse, accents ni espaces autour. */
export const nameKey = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim();

/** Formes françaises et anglaises d'une même langue ; mêmes entrées, même ordre qu'ai-service (services/languages.py). */
const LANGUAGE_ALIASES: [string, RegExp][] = [
  ['signes', /\b(?:langues? des signes|sign language|lsf)\b/],
  ['francais', /\b(?:francais|french)\b/],
  ['anglais', /\b(?:anglais|english)\b/],
  ['arabe', /\b(?:arabe|arabic)\b/],
  ['espagnol', /\b(?:espagnol|spanish|castillan|espanol)\b/],
  ['allemand', /\b(?:allemand|german|deutsch)\b/],
  ['italien', /\b(?:italien|italian|italiano)\b/],
  ['portugais', /\b(?:portugais|portuguese)\b/],
  ['neerlandais', /\b(?:neerlandais|hollandais|dutch)\b/],
  ['chinois', /\b(?:chinois|chinese|mandarin)\b/],
  ['japonais', /\b(?:japonais|japanese)\b/],
  ['coreen', /\b(?:coreen|korean)\b/],
  ['russe', /\b(?:russe|russian)\b/],
  ['turc', /\b(?:turc|turkish)\b/],
  ['polonais', /\b(?:polonais|polish)\b/],
  ['roumain', /\b(?:roumain|romanian)\b/],
  ['ukrainien', /\b(?:ukrainien|ukrainian)\b/],
  ['grec', /\b(?:grec|greek)\b/],
  ['suedois', /\b(?:suedois|swedish)\b/],
  ['norvegien', /\b(?:norvegien|norwegian)\b/],
  ['danois', /\b(?:danois|danish)\b/],
  ['finnois', /\b(?:finnois|finlandais|finnish)\b/],
  ['tcheque', /\b(?:tcheque|czech)\b/],
  ['hongrois', /\b(?:hongrois|hungarian)\b/],
  ['hebreu', /\b(?:hebreu|hebrew)\b/],
  ['persan', /\b(?:persan|persian|farsi)\b/],
  ['berbere', /\b(?:berbere|amazigh|berber|tamazight)\b/],
  ['vietnamien', /\b(?:vietnamien|vietnamese)\b/],
];

/** Clé de comparaison d'une langue : « English » et « Anglais » désignent la même. */
export function languageKey(name: string): string {
  const folded = nameKey(name);
  return LANGUAGE_ALIASES.find(([, pattern]) => pattern.test(folded))?.[0] ?? folded;
}

/** Rang d'un niveau de langue, de A1 (0) à langue maternelle (6). */
export const languageRank = (level: LanguageLevel) => LANGUAGE_LEVELS.indexOf(level);

/** « B2 », « langue maternelle ». */
export const languageLevelShort = (level: LanguageLevel) => (level === 'NATIVE' ? 'langue maternelle' : level);

/** Accepte l'ancien format (nom seul) : le niveau reste « à confirmer ». */
export function toSkill(value: string | Partial<CandidateSkill> & { name: string }): CandidateSkill {
  if (typeof value === 'string') return { name: value, level: null, years: null };
  return { name: value.name, level: value.level ?? null, years: value.years ?? null };
}

export function toLanguage(value: string | Partial<CandidateLanguage> & { language: string }): CandidateLanguage {
  if (typeof value === 'string') return { language: value, level: null };
  return { language: value.language, level: value.level ?? null };
}

export const skillNames = (skills: CandidateSkill[]) => skills.map((s) => s.name);
export const languageNames = (languages: CandidateLanguage[]) => languages.map((l) => l.language);

/** « Java · Expert · 6 ans », « Docker · à confirmer ». */
export function skillLabel(skill: CandidateSkill) {
  const parts = [skill.name, skill.level ? SKILL_LEVEL_TEXT[skill.level] : 'à confirmer'];
  if (skill.years !== null && skill.years !== undefined) parts.push(`${skill.years} an${skill.years > 1 ? 's' : ''}`);
  return parts.join(' · ');
}

/** « Anglais · B2 », « Arabe · langue maternelle », « Allemand ». */
export function languageLabel(language: CandidateLanguage) {
  if (!language.level) return language.language;
  return `${language.language} · ${language.level === 'NATIVE' ? 'langue maternelle' : language.level}`;
}
