import { HttpError } from '../../lib/errors';
import { MAX_PROJECTS, portfolioIssues } from '../../lib/portfolio';
import { skillNames } from '../../lib/skills';
import type { CandidateProfile, Portfolio, PortfolioSection } from '../../types';
import type { PortfolioApi } from '../portfolio';
import { clone, db, delay, findProfile, requireRole, save } from './store';

function myProfile() {
  const profile = findProfile(requireRole('CANDIDATE').id);
  if (!profile) throw new HttpError(404, 'Créez d’abord votre profil.');
  return profile;
}

const draft = (profile: CandidateProfile): Portfolio => ({
  slug: `${profile.firstName}-${profile.lastName}`
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 30)
    .replace(/^-|-$/g, '')
    .concat('-', profile.id.slice(0, 4)),
  published: false,
  githubUrl: null,
  linkedinUrl: null,
  websiteUrl: null,
  projects: [],
  sections: ['ABOUT', 'SKILLS'],
});

/** A one-page PDF in a built-in font: enough for the demo, the real layouts are drawn by user-service. */
function demoPdf(lines: string[]) {
  const escape = (s: string) => s.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\xff]/g, '?');
  const text = `BT /F1 11 Tf 50 790 Td 16 TL ${lines.map((l) => `(${escape(l.slice(0, 95))}) Tj T*`).join(' ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const start = pdf.length;
  const table = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `xref\n0 6\n0000000000 65535 f \n${table}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  // Latin-1: one byte per character, so the offsets above stay right.
  return new Blob([Uint8Array.from([...pdf], (c) => c.charCodeAt(0))], { type: 'application/pdf' });
}

export const mockPortfolioApi: PortfolioApi = {
  async mine() {
    await delay(150);
    const profile = myProfile();
    return clone(db.portfolios[profile.id] ?? draft(profile));
  },
  async save(portfolio) {
    await delay();
    const profile = myProfile();
    const issues = portfolioIssues(portfolio);
    if (portfolio.projects.length > MAX_PROJECTS) issues.projects = `${MAX_PROJECTS} projets maximum`;
    if (Object.keys(issues).length) throw new HttpError(400, 'Requête invalide', issues);
    if (Object.entries(db.portfolios).some(([id, p]) => id !== profile.id && p.slug === portfolio.slug)) {
      throw new HttpError(409, 'Cette adresse est déjà prise, choisissez-en une autre.');
    }
    db.portfolios[profile.id] = clone(portfolio);
    save();
    return clone(portfolio);
  },
  async publicPage(slug) {
    await delay();
    const [id, portfolio] = Object.entries(db.portfolios).find(([, p]) => p.slug === slug && p.published) ?? [];
    const profile = id ? findProfile(id) : undefined;
    if (!portfolio || !profile) throw new HttpError(404, 'Portfolio introuvable.');
    const shared = <T,>(section: PortfolioSection, value: T) => (portfolio.sections.includes(section) ? clone(value) : null);
    return {
      slug,
      firstName: profile.firstName,
      lastName: profile.lastName,
      headline: profile.headline ?? null,
      location: shared('LOCATION', profile.location),
      about: shared('ABOUT', profile.about ?? null),
      skills: shared('SKILLS', skillNames(profile.skills)),
      experiences: shared('EXPERIENCES', profile.experiences),
      education: shared('EDUCATION', profile.education),
      languages: shared('LANGUAGES', profile.languages),
      certifications: shared('CERTIFICATIONS', profile.certifications ?? []),
      githubUrl: portfolio.githubUrl,
      linkedinUrl: portfolio.linkedinUrl,
      websiteUrl: portfolio.websiteUrl,
      projects: clone(portfolio.projects),
    };
  },
  async resume(template) {
    const { headline, about, skills } = myProfile();
    return mockPortfolioApi.adaptedResume({ template, headline: headline ?? null, about: about ?? null, skills: skillNames(skills) });
  },
  async adaptedResume({ template, headline, about, skills }) {
    await delay();
    const p = myProfile();
    return demoPdf([
      `${p.firstName} ${p.lastName}`,
      headline ?? '',
      [p.email, p.phone, p.location].filter(Boolean).join(' | '),
      `(modèle ${template}, version de démonstration)`,
      '',
      ...(about ? [about, ''] : []),
      'Expérience',
      ...p.experiences.map((e) => `- ${e.title}, ${e.company} (${e.startDate} - ${e.endDate ?? "aujourd'hui"})`),
      '',
      'Formation',
      ...p.education.map((e) => `- ${e.degree}, ${e.institution}${e.year ? ` (${e.year})` : ''}`),
      '',
      `Compétences : ${skills.filter((s) => skillNames(p.skills).includes(s)).join(', ')}`,
    ]);
  },
};
