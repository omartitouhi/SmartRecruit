import type { Portfolio, PortfolioSection, ResumeTemplate } from '../types';

/** Same rules as user-service (BE-USER-07). */
export const SLUG_PATTERN = /^(?=.{3,40}$)[a-z0-9]+(-[a-z0-9]+)*$/;
const HTTPS = /^https:\/\/[^\s/<>"'][^\s<>"']*$/;
export const MAX_PROJECTS = 20;

export const SECTION_LABEL: Record<PortfolioSection, string> = {
  ABOUT: 'Présentation',
  LOCATION: 'Ville',
  SKILLS: 'Compétences',
  EXPERIENCES: 'Expériences',
  EDUCATION: 'Formation',
  LANGUAGES: 'Langues',
  CERTIFICATIONS: 'Certifications',
};

/** Erreurs par champ, avec les mêmes clés que le backend (`projects[0].url`). */
export function portfolioIssues(p: Portfolio): Record<string, string> {
  const issues: Record<string, string> = {};
  const invalid = (url: string | null) => Boolean(url?.trim()) && !HTTPS.test(url!.trim());
  if (!SLUG_PATTERN.test(p.slug)) issues.slug = 'De 3 à 40 caractères : lettres minuscules sans accent, chiffres et tirets.';
  for (const key of ['githubUrl', 'linkedinUrl', 'websiteUrl'] as const) {
    if (invalid(p[key])) issues[key] = 'L’adresse doit commencer par https://';
  }
  p.projects.forEach((project, i) => {
    if (!project.title.trim()) issues[`projects[${i}].title`] = 'Donnez un titre au projet.';
    if (invalid(project.url)) issues[`projects[${i}].url`] = 'L’adresse doit commencer par https://';
  });
  return issues;
}

export const RESUME_TEMPLATES: { value: ResumeTemplate; label: string }[] = [
  { value: 'classique', label: 'Classique' },
  { value: 'moderne', label: 'Moderne' },
  { value: 'compact', label: 'Compact' },
];
