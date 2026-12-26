import { useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { companiesApi } from '../../api/companies';
import { jobsApi } from '../../api/jobs';
import { JobRow } from '../../components/domain/JobList';
import { ErrorState, SkeletonRows } from '../../components/ui/States';
import { withSource } from '../../lib/applicationSource';
import { jobPath } from '../../lib/audience';
import { brandProps } from '../../lib/brandColor';
import { careersPath, WIDGET_HEIGHT } from '../../lib/careers';
import { pluralize } from '../../lib/format';
import { applyTheme } from '../../lib/theme';
import { useAsync } from '../../lib/useAsync';

const SHOWN = 10;

/**
 * FE-JOB-25 — offres d'une entreprise dans une page de son propre site (public/widget.js). Tout s'ouvre dans un nouvel
 * onglet, et la hauteur est envoyée à la page qui la contient.
 */
export function EmbeddedJobsPage() {
  const { slug = '' } = useParams();
  const root = useRef<HTMLDivElement>(null);
  const data = useAsync(async () => {
    const company = await companiesApi.getBySlug(slug);
    return { company, jobs: await jobsApi.search({ companyId: company.id, size: SHOWN }) };
  }, [slug]);

  // The page of the company is light whatever the visitor's own choice on SmartRecruit.
  useEffect(() => {
    applyTheme('light');
    document.documentElement.classList.add('embedded');
    const element = root.current;
    if (!element || window.parent === window || typeof ResizeObserver !== 'function') return;
    // The address of the containing page is unknown, and a height is no secret.
    const observer = new ResizeObserver(() => window.parent.postMessage({ type: WIDGET_HEIGHT, height: element.offsetHeight }, '*'));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const brand = brandProps(data.data?.company.brandColor);
  const total = data.data?.jobs.totalElements ?? 0;
  return (
    <div ref={root} className={`embed${brand.className}`} style={brand.style}>
      {data.error ? (
        data.error.status === 404 ? <p className="muted">Offres indisponibles.</p> : <ErrorState error={data.error} onRetry={data.reload} />
      ) : !data.data ? (
        <SkeletonRows rows={3} />
      ) : (
        <>
          {total === 0 ? (
            <p>Aucune offre publiée pour l’instant.</p>
          ) : (
            <ul className="job-list panel panel--flush">
              {data.data.jobs.content.map((job) => (
                <li key={job.id} className="job-list__item">
                  <a className="job-row" href={withSource(jobPath(job.id), 'widget')} target="_blank" rel="noopener">
                    <JobRow job={job} />
                  </a>
                </li>
              ))}
            </ul>
          )}
          <p className="embed__foot">
            <a className="text-link" href={careersPath(slug)} target="_blank" rel="noopener">
              {total > SHOWN ? `Voir les ${pluralize(total, 'offre')}` : 'Découvrir l’entreprise'}
            </a>
            <span className="muted">Propulsé par SmartRecruit</span>
          </p>
        </>
      )}
    </div>
  );
}
