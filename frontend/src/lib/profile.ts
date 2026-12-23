import type { CandidateProfile, CandidateProfileVisibility, Certification } from '../types';

export const HEADLINE_MAX = 120;
export const ABOUT_MAX = 2000;
export const MAX_CERTIFICATIONS = 30;
export const MAX_SOFT_SKILLS = 10;
export const MAX_INTERESTS = 10;

export const SOFT_SKILL_SUGGESTIONS = [
  'Adaptabilité',
  'Autonomie',
  'Communication',
  'Créativité',
  'Curiosité',
  'Écoute',
  'Empathie',
  'Esprit critique',
  'Esprit d’équipe',
  'Gestion du stress',
  'Gestion du temps',
  'Leadership',
  'Négociation',
  'Organisation',
  'Pédagogie',
  'Prise de décision',
  'Résolution de problèmes',
  'Rigueur',
  'Sens du service',
];

export const EMPTY_CERTIFICATION: Certification = { name: '', issuer: '', issuedAt: '', expiresAt: null, credentialUrl: null };

/** Même règle que user-service : dernier jour de validité inclus, en UTC. */
export const isExpired = (expiresAt: string | null, today = new Date().toISOString().slice(0, 10)) =>
  expiresAt !== null && expiresAt < today;

export const isHttpsLink = (url: string) => /^https:\/\/[^\s/<>"'][^\s<>"']*$/.test(url);

/** Erreurs des certifications, sous les mêmes clés que l'API (BE-USER-12). */
export function certificationIssues(certifications: Certification[]) {
  const found: Record<string, string> = {};
  certifications.forEach((c, i) => {
    const key = `certifications[${i}]`;
    if (!c.name.trim()) found[`${key}.name`] = 'Le nom est obligatoire.';
    if (!c.issuer.trim()) found[`${key}.issuer`] = 'L’organisme est obligatoire.';
    if (!c.issuedAt) found[`${key}.issuedAt`] = 'La date d’obtention est obligatoire.';
    if (c.issuedAt && c.expiresAt && c.expiresAt < c.issuedAt) found[`${key}.expiresAt`] = 'L’expiration précède l’obtention.';
    if (c.credentialUrl && !isHttpsLink(c.credentialUrl)) found[`${key}.credentialUrl`] = 'Le lien doit commencer par https://.';
  });
  return found;
}

/** Réglages d'un profil qui n'y a pas touché : champs visibles (BE-USER-15), mais absent de la CVthèque (BE-USER-06). */
export const DEFAULT_VISIBILITY: CandidateProfileVisibility = {
  phone: true,
  location: true,
  expectedSalary: true,
  searchable: false,
};

/** Profil tel que user-service l'envoie aux recruteurs ; l'email reste toujours visible. */
export function recruiterView(profile: CandidateProfile, visibility = profile.visibility ?? DEFAULT_VISIBILITY): CandidateProfile {
  return {
    ...profile,
    phone: visibility.phone ? profile.phone : null,
    location: visibility.location ? profile.location : null,
    preferences: profile.preferences && {
      ...profile.preferences,
      expectedSalary: visibility.expectedSalary ? profile.preferences.expectedSalary : null,
    },
    visibility: null,
  };
}
