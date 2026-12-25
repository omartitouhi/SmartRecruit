import { Link, useParams, useSearchParams } from 'react-router-dom';
import { companiesApi } from '../../api/companies';
import { jobsApi } from '../../api/jobs';
import { CompanyHeading, CompanyPresentation } from '../../components/domain/CompanyPresentation';
import { CompanyReviews } from '../../components/domain/CompanyReviews';
import { JobList } from '../../components/domain/JobList';
import { ShareButton } from '../../components/domain/ShareButton';
import { ButtonLink } from '../../components/ui/Button';
import { CoverImage } from '../../components/ui/CoverImage';
import { Pager } from '../../components/ui/Pager';
import { EmptyState, ErrorState, PageSkeleton, SkeletonRows } from '../../components/ui/States';
import { companyPath, jobsPath, type Audience } from '../../lib/audience';
import { brandProps } from '../../lib/brandColor';
import { pluralize } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

const PAGE_SIZE = 10;

/**
 * Page publique d'une entreprise (EXT-FE, FE-COMP-06 à 16) : sa présentation, ses avis et ses offres publiées,
 * paginées. Un visiteur sans compte voit tout, sauf les avis.
 */
export function CompanyPage({ audience = 'candidate' }: { audience?: Audience }) {
  const { companyId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const page = Number(params.get('page') ?? 0);
  const company = useAsync(() => companiesApi.get(companyId), [companyId]);
  const jobs = useAsync(
    () => jobsApi.search({ companyId, page, size: PAGE_SIZE }),
    [companyId, page],
  );
  useDocumentTitle(company.data?.name ?? 'Entreprise');

  if (company.error) {
    return (
      <div className="page page--doc">
        {company.error.status === 404 ? (
          <EmptyState title="Entreprise introuvable" action={<ButtonLink to={jobsPath(audience)}>Retour aux offres</ButtonLink>}>
            Cette entreprise n’existe pas ou n’est plus présente sur SmartRecruit.
          </EmptyState>
        ) : (
          <ErrorState error={company.error} onRetry={company.reload} />
        )}
      </div>
    );
  }
  if (company.loading || !company.data) return <PageSkeleton />;

  const { name, bannerUrl } = company.data;
  const brand = brandProps(company.data.brandColor);
  const total = jobs.data?.totalElements ?? 0;

  return (
    <div className={`page${brand.className}`} style={brand.style}>
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to={jobsPath(audience)}>Offres</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{name}</span>
      </nav>

      {bannerUrl && <CoverImage sources={[bannerUrl]} />}

      <header className="page-head company-head">
        <CompanyHeading company={company.data} />
        <div className="company-head__side">
          {jobs.data && <p className="muted">{pluralize(total, 'offre publiée', 'offres publiées')}</p>}
          <ShareButton path={companyPath(companyId)} />
        </div>
      </header>

      <CompanyPresentation company={company.data} compare={audience === 'candidate'} />

      <CompanyReviews companyId={companyId} audience={audience} />

      <section className="stack detail-section" aria-labelledby="company-jobs-title">
        <h2 className="section-title" id="company-jobs-title">
          Offres de {name}
        </h2>
        {jobs.error ? (
          <ErrorState error={jobs.error} onRetry={jobs.reload} />
        ) : !jobs.data ? (
          <div className="panel">
            <SkeletonRows rows={3} />
          </div>
        ) : jobs.data.content.length === 0 ? (
          <EmptyState title="Aucune offre publiée pour l’instant" action={<ButtonLink to={jobsPath(audience)}>Voir les autres offres</ButtonLink>}>
            Revenez plus tard : les nouvelles offres de {name} apparaîtront ici.
          </EmptyState>
        ) : (
          <div aria-busy={jobs.loading} style={{ opacity: jobs.loading ? 0.6 : 1 }}>
            <JobList jobs={jobs.data.content} audience={audience} companyName={name} />
            <Pager
              page={page}
              totalPages={jobs.data.totalPages}
              onPage={(next) => setParams(next ? { page: String(next) } : {})}
              label="Pagination des offres"
            />
          </div>
        )}
      </section>
    </div>
  );
}
