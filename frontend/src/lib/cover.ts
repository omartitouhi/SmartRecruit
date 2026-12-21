import { jobsApi } from '../api/jobs';
import type { Job } from '../types';
import { useBlobUrl } from './useBlobUrl';

const load = (key: string) => {
  const [id, coverUrl] = key.split(' ');
  return jobsApi.getCover({ id, coverUrl });
};

/** Couverture d'une offre ; `loading` tant que l'on ne sait pas s'il y a une image à montrer. */
export function useJobCover({ id, coverUrl }: Pick<Job, 'id' | 'coverUrl'>) {
  return useBlobUrl(coverUrl ? `${id} ${coverUrl}` : null, load);
}
