/**
 * BE-JOB-08 / FE-JOB-06 — qui regarde une offre ou une entreprise : un candidat dans son espace, un visiteur sans
 * compte, ou un recruteur ou un admin connecté qui ouvre un lien partagé.
 */
export type Audience = 'candidate' | 'visitor' | 'member';

export const jobPath = (id: string, audience: Audience = 'visitor') => `${audience === 'candidate' ? '/candidate' : ''}/jobs/${id}`;
/** Recherche d'offres : le portail public, ou celle de l'espace candidat. */
export const jobsPath = (audience: Audience = 'visitor') => (audience === 'candidate' ? '/candidate/jobs' : '/jobs');
export const companyPath = (id: string, audience: Audience = 'visitor') =>
  `${audience === 'candidate' ? '/candidate' : ''}/companies/${id}`;

/** Connexion, puis retour à la page ouverte. */
export const loginPath = (next: string) => `/login?next=${encodeURIComponent(next)}`;

/** Seul un chemin interne est accepté comme destination après la connexion. */
export function safeNext(next: string | null) {
  return next && /^\/(?![/\\])/.test(next) ? next : null;
}
