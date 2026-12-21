import type { CandidateProfile } from '../types';

export interface ProfileAction {
  id: string;
  label: string;
  /** Points gagnés, sur 100. */
  points: number;
  to: string;
}

const PAGE = '/candidate/profile';

/**
 * FE-USER-14 — sections du profil et leur poids (total 100), le CV et les compétences comptant le plus car le score
 * en dépend. Les certifications et les centres d'intérêt, que tout le monde n'a pas, ne sont pas comptés.
 */
const SECTIONS: (ProfileAction & { done: (p: CandidateProfile) => boolean })[] = [
  { id: 'cv', label: 'Déposer votre CV', points: 20, to: `${PAGE}#cv`, done: (p) => p.cvUrl !== null },
  { id: 'skills', label: 'Ajouter au moins 3 compétences', points: 15, to: `${PAGE}?step=3`, done: (p) => p.skills.length >= 3 },
  { id: 'experiences', label: 'Ajouter une expérience', points: 15, to: `${PAGE}?step=2`, done: (p) => p.experiences.length > 0 },
  { id: 'preferences', label: 'Indiquer votre disponibilité', points: 10, to: `${PAGE}#recherche`, done: (p) => Boolean(p.preferences?.availability) },
  { id: 'education', label: 'Ajouter une formation', points: 10, to: `${PAGE}?step=2`, done: (p) => p.education.length > 0 },
  { id: 'about', label: 'Écrire votre présentation', points: 8, to: `${PAGE}?step=1`, done: (p) => Boolean(p.about) },
  { id: 'headline', label: 'Ajouter un titre professionnel', points: 7, to: `${PAGE}?step=1`, done: (p) => Boolean(p.headline) },
  { id: 'photo', label: 'Ajouter une photo', points: 5, to: `${PAGE}?step=1`, done: (p) => Boolean(p.photoUrl) },
  { id: 'languages', label: 'Ajouter une langue', points: 5, to: `${PAGE}?step=3`, done: (p) => p.languages.length > 0 },
  { id: 'softSkills', label: 'Ajouter vos soft skills', points: 5, to: `${PAGE}?step=3`, done: (p) => Boolean(p.softSkills?.length) },
];

/** Pourcentage de complétude et les actions restantes, de la plus utile à la moins utile. */
export function profileCompleteness(profile: CandidateProfile): { percent: number; actions: ProfileAction[] } {
  const missing = SECTIONS.filter((s) => !s.done(profile)).sort((a, b) => b.points - a.points);
  return {
    percent: 100 - missing.reduce((sum, s) => sum + s.points, 0),
    actions: missing.map(({ id, label, points, to }) => ({ id, label, points, to })),
  };
}
