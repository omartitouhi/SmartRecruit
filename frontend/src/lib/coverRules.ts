export const COVER_MAX_BYTES = 2 * 1024 * 1024;
export const COVER_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/** Changement d'image choisi dans le formulaire : un fichier à envoyer, 'remove', ou null si rien ne change. */
export type CoverChange = File | 'remove' | null;

/** Mêmes règles que job-service (BE-JOB-24) ; undefined si le fichier convient. */
export function coverIssue(file: Pick<File, 'type' | 'size'>) {
  if (!COVER_TYPES.includes(file.type)) return 'Choisissez une image PNG, JPEG ou WebP.';
  if (file.size === 0) return 'Ce fichier est vide.';
  if (file.size > COVER_MAX_BYTES) return 'L’image ne doit pas dépasser 2 Mo.';
  return undefined;
}
