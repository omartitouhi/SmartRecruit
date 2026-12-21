import { Link, useParams, useSearchParams } from 'react-router-dom';
import { companiesApi } from '../../api/companies';
import { jobsApi } from '../../api/jobs';
import { BenefitsList } from '../../components/domain/BenefitsList';
import { CompanyFacts } from '../../components/domain/CompanyFacts';
import { CompanyGallery } from '../../components/domain/CompanyGallery';
import { CompanyReviews } from '../../components/domain/CompanyReviews';
import { CompanyStack } from '../../components/domain/CompanyStack';
import { JobMeta } from '../../components/domain/JobMeta';
import { JobTags } from '../../components/domain/JobTags';
import { SaveJobButton } from '../../components/domain/SaveJobButton';
import { ShareButton } from '../../components/domain/ShareButton';
import { ButtonLink } from '../../components/ui/Button';
import { CoverImage } from '../../components/ui/CoverImage';
import { Pager } from '../../components/ui/Pager';
import { EmptyState, ErrorState, PageSkeleton, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { companyPath, jobPath, loginPath, type Audience } from '../../lib/audience';
import { brandProps } from '../../lib/brandColor';
import { videoEmbedUrl } from '../../lib/companyPage';
import { deadlineLabel, formatDateShort, initials, pluralize } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

const PAGE_SIZE = 10;

/**
 * Page publique d'une entreprise (EXT-FE, FE-COMP-06 à 16) : sa présentation, ses avis et ses offres publiées,
 * paginées. Un visiteur sans compte voit la présentation ; la liste des offres et les avis demandent une connexion.
 */
export function CompanyPage({ audience = 'candidate' }: { audience?: Audience }) {
  const { companyId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const page = Number(params.get('page') ?? 0);
  const company = useAsync(() => companiesApi.get(companyId), [companyId]);
  const jobs = useAsync(
    () => (audience === 'visitor' ? Promise.resolve(null) : jobsApi.search({ companyId, page, size: PAGE_SIZE })),
    [audience, companyId, page],
  );
  useDocumentTitle(company.data?.name ?? 'Entreprise');

  if (company.error) {
    return (
      <div className="page page--doc">
        {company.error.status === 404 ? (
          <EmptyState title="Entreprise introuvable" action={<ButtonLink to={audience === 'candidate' ? '/candidate/jobs' : '/'}>{audience === 'candidate' ? 'Retour aux offres' : 'Page d’accueil'}</ButtonLink>}>
            Cette entreprise n’existe pas ou n’est plus présente sur SmartRecruit.
          </EmptyState>
        ) : (
          <ErrorState error={company.error} onRetry={company.reload} />
        )}
      </div>
    );
  }
  if (company.loading || !company.data) return <PageSkeleton />;

  const { name, sector, description, logoUrl, bannerUrl, tagline, videoUrl } = company.data;
  const { benefits = [], photos = [], values = [], testimonials = [], technologies = [] } = company.data;
  const brand = brandProps(company.data.brandColor);
  const video = videoEmbedUrl(videoUrl);
  const total = jobs.data?.totalElements ?? 0;

  return (
    <div className={`page${brand.className}`} style={brand.style}>
      <nav className="crumbs" aria-label="Fil d’Ariane">
        {audience === 'candidate' && (
          <>
            <Link to="/candidate/jobs">Offres</Link>
            <span aria-hidden="true">/</span>
          </>
        )}
        <span aria-current="page">{name}</span>
      </nav>

      {bannerUrl && <CoverImage sources={[bannerUrl]} />}

      <header className="page-head company-head">
        <div className="company-head__id">
          {logoUrl ? (
            <img className="company-head__logo" src={logoUrl} alt="" width={56} height={56} />
          ) : (
            <span className="company-head__logo company-head__logo--initials" aria-hidden="true">
              {initials(name)}
            </span>
          )}
          <div>
            <h1 className="page-head__title">{name}</h1>
            {tagline && <p className="company-head__tagline">{tagline}</p>}
            <p className="page-head__text">{sector}</p>
          </div>
        </div>
        <div className="company-head__side">
          {jobs.data && <p className="muted">{pluralize(total, 'offre publiée', 'offres publiées')}</p>}
          <ShareButton path={companyPath(companyId)} />
        </div>
      </header>

      {(description || benefits.length > 0) && (
        <section className="panel company-intro" aria-labelledby="about-title" style={{ marginBottom: 'var(--space-6)' }}>
          <h2 className="panel__title" id="about-title">
            À propos
          </h2>
          {description && <p className="company-intro__text">{description}</p>}
          {benefits.length > 0 && (
            <>
              <h3 className="job-description__sub">Avantages</h3>
              <BenefitsList items={benefits} />
            </>
          )}
        </section>
      )}

      <CompanyFacts company={company.data} />

      {values.length > 0 && (
        <section className="detail-section" aria-labelledby="values-title">
          <h2 className="section-title" id="values-title">
            Nos valeurs
          </h2>
          <ul className="company-values">
            {values.map((v) => (
              <li key={v}>{v}</li>
            ))}
          </ul>
        </section>
      )}

      <CompanyStack technologies={technologies} compare={audience === 'candidate'} />
      <CompanyGallery photos={photos} companyName={name} />

      {video && (
        <section className="detail-section" aria-labelledby="video-title">
          <h2 className="section-title" id="video-title">
            En vidéo
          </h2>
          <iframe
            className="company-video"
            src={video}
            title={`Vidéo de présentation de ${name}`}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
          />
        </section>
      )}

      {testimonials.length > 0 && (
        <section className="detail-section" aria-labelledby="testimonials-title">
          <h2 className="section-title" id="testimonials-title">
            Ils y travaillent
          </h2>
          <ul className="testimonials">
            {testimonials.map((t) => (
              <li key={`${t.name} ${t.text}`} className="panel">
                <blockquote>{t.text}</blockquote>
                <p>
                  <span className="cell-strong">{t.name}</span>
                  <span className="muted"> · {t.jobTitle}</span>
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <CompanyReviews companyId={companyId} audience={audience} />

      <section className="stack detail-section" aria-labelledby="company-jobs-title">
        <h2 className="section-title" id="company-jobs-title">
          Offres de {name}
        </h2>
        {audience === 'visitor' ? (
          <div className="panel company-invite">
            <p>Connectez-vous pour parcourir les offres de {name} et voir votre score de compatibilité.</p>
            <ButtonLink to={loginPath(companyPath(companyId))}>Se connecter</ButtonLink>
          </div>
        ) : jobs.error ? (
          <ErrorState error={jobs.error} onRetry={jobs.reload} />
        ) : !jobs.data ? (
          <div className="panel">
            <SkeletonRows rows={3} />
          </div>
        ) : jobs.data.content.length === 0 ? (
          <EmptyState title="Aucune offre publiée pour l’instant" action={audience === 'candidate' && <ButtonLink to="/candidate/jobs">Voir les autres offres</ButtonLink>}>
            Revenez plus tard : les nouvelles offres de {name} apparaîtront ici.
          </EmptyState>
        ) : (
          <div aria-busy={jobs.loading} style={{ opacity: jobs.loading ? 0.6 : 1 }}>
            <ul className="job-list panel panel--flush">
              {jobs.data.content.map((job) => {
                const deadline = deadlineLabel(job.applicationDeadline);
                return (
                  <li key={job.id} className="job-list__item">
                    <Link to={jobPath(job.id, audience)} className="job-row">
                      <span className="job-row__main">
                        <span className="job-row__title">{job.title}</span>
                        <JobMeta
                          companyName={job.companyName ?? name}
                          location={job.location}
                          contractType={job.contractType}
                          experienceLevel={job.experienceLevel}
                          workMode={job.workMode}
                          salaryMin={job.salaryMin}
                          salaryMax={job.salaryMax}
                          category={job.category}
                        />
                      </span>
                      <span className="job-row__side">
                        <span className="muted">Publiée le {formatDateShort(job.publishedAt)}</span>
                        {deadline && deadline.tone !== 'grey' && <Tag tone={deadline.tone}>{deadline.label}</Tag>}
                        <span className="job-row__cta">Voir l’offre</span>
                      </span>
                    </Link>
                    {job.saved !== null && job.saved !== undefined && (
                      <SaveJobButton jobId={job.id} saved={job.saved} title={job.title} compact />
                    )}
                    <JobTags tags={job.tags} />
                  </li>
                );
              })}
            </ul>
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
