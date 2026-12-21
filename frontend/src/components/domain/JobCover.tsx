import { useJobCover } from '../../lib/cover';
import type { Job } from '../../types';
import { CoverImage } from '../ui/CoverImage';

/** FE-JOB-24 — couverture de l'offre, sinon bannière de l'entreprise, sinon rien. */
export function JobCover({ job, bannerUrl }: { job: Pick<Job, 'id' | 'coverUrl'>; bannerUrl?: string | null }) {
  const cover = useJobCover(job);
  if (cover.loading) return <div className="cover cover--loading" aria-hidden="true" />;
  return <CoverImage sources={[cover.url, bannerUrl]} />;
}
