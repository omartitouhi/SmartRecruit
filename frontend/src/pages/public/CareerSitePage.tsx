import { useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { companiesApi } from '../../api/companies';
import { jobsApi } from '../../api/jobs';
import { useAuth } from '../../auth/context';
import { CompanyHeading, CompanyPresentation } from '../../components/domain/CompanyPresentation';
import { JobList } from '../../components/domain/JobList';
import { DemoBanner } from '../../components/layout/Brand';
import { LanguageToggle } from '../../components/layout/LanguageToggle';
import { ThemeToggle } from '../../components/layout/ThemeToggle';
import { Button, ButtonLink } from '../../components/ui/Button';
import { CoverImage } from '../../components/ui/CoverImage';
import { SelectField, TextField } from '../../components/ui/Field';
import { Pager } from '../../components/ui/Pager';
import { EmptyState, ErrorState, PageSkeleton, SkeletonRows } from '../../components/ui/States';
import { brandProps } from '../../lib/brandColor';
import { CONTRACT_LABEL, pluralize } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { CompanyPublic, ContractType } from '../../types';

const PAGE_SIZE = 20;

/** FE-COMP-17 — site carrières d'une entreprise, à ses couleurs et sans compte : ses offres, puis sa présentation. */
export function CareerSitePage() {
  const { slug = '' } = useParams();
  const { status, account } = useAuth();
  const company = useAsync(() => companiesApi.getBySlug(slug), [slug]);
  useDocumentTitle(company.data ? `Offres d’emploi chez ${company.data.name}` : 'Site carrières');

  if (company.error) {
    return (
      <main id="main" className="page page--doc" tabIndex={-1}>
        {company.error.status === 404 ? (
          <EmptyState title="Site introuvable" action={<ButtonLink to="/jobs">Voir toutes les offres</ButtonLink>}>
            Aucune entreprise n’utilise cette adresse. Elle a peut-être changé.
          </EmptyState>
        ) : (
          <ErrorState error={company.error} onRetry={company.reload} />
        )}
      </main>
    );
  }
  if (!company.data || status === 'loading') return <PageSkeleton />;

  const brand = brandProps(company.data.brandColor);
  return (
    <div className={`careers${brand.className}`} style={brand.style}>
      <a className="skip-link" href="#main">
        Aller au contenu
      </a>
      <DemoBanner />
      <main id="main" className="page" tabIndex={-1}>
        {company.data.bannerUrl && <CoverImage sources={[company.data.bannerUrl]} />}
        <header className="page-head company-head">
          <CompanyHeading company={company.data} />
          <div className="company-head__side">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </header>
        <OpenPositions company={company.data} audience={account?.role === 'CANDIDATE' ? 'candidate' : 'visitor'} />
        <CompanyPresentation company={company.data} />
      </main>
      <footer className="footer">
        <div className="footer__in">
          <span className="footer__spacer">{company.data.name}</span>
          <Link to="/jobs">Offres des autres entreprises</Link>
          <Link to="/">Propulsé par SmartRecruit</Link>
        </div>
      </footer>
    </div>
  );
}

function OpenPositions({ company, audience }: { company: CompanyPublic; audience: 'candidate' | 'visitor' }) {
  const [params, setParams] = useSearchParams();
  const filters = {
    keyword: params.get('keyword') ?? '',
    location: params.get('location') ?? '',
    contractType: (params.get('contractType') ?? '') as ContractType | '',
  };
  const page = Number(params.get('page') ?? 0);
  const key = params.toString();
  const jobs = useAsync(() => jobsApi.search({ ...filters, companyId: company.id, page, size: PAGE_SIZE }), [company.id, key]);
  // The lists of values only help: without them the search still works.
  const facets = useAsync(() => jobsApi.facets({ ...filters, companyId: company.id }).catch(() => null), [company.id, key]).data;
  const [keyword, setKeyword] = useState(filters.keyword);
  // Back and forward change the address: the field follows.
  const [shown, setShown] = useState(filters.keyword);
  if (shown !== filters.keyword) {
    setShown(filters.keyword);
    setKeyword(filters.keyword);
  }
  const filtered = Object.values(filters).some(Boolean);

  function apply(next: Partial<typeof filters>, nextPage = 0) {
    const query = new URLSearchParams();
    Object.entries({ ...filters, ...next }).forEach(([name, value]) => value && query.set(name, value));
    if (nextPage) query.set('page', String(nextPage));
    setParams(query, { preventScrollReset: true });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    apply({ keyword: keyword.trim() });
  }

  const cities = [...new Set([...(facets?.locations ?? []).map((f) => f.value), ...(filters.location ? [filters.location] : [])])];
  const contracts = Object.entries(CONTRACT_LABEL).filter(
    ([value]) => value === filters.contractType || !facets || facets.contractTypes.some((f) => f.value === value && f.count > 0),
  );

  return (
    <section className="stack detail-section" aria-labelledby="positions-title">
      <h2 className="section-title" id="positions-title">
        Nos offres
      </h2>
      <form className="toolbar panel" onSubmit={onSubmit} role="search" aria-label="Filtrer les offres">
        <TextField label="Recherche" placeholder="Intitulé, compétence…" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
        <SelectField
          label="Ville"
          placeholder="Toutes"
          value={filters.location}
          onChange={(e) => apply({ location: e.target.value })}
          options={cities.map((value) => ({ value, label: value }))}
        />
        <SelectField
          label="Contrat"
          placeholder="Tous"
          value={filters.contractType}
          onChange={(e) => apply({ contractType: e.target.value as ContractType | '' })}
          options={contracts.map(([value, label]) => ({ value, label }))}
        />
        <Button type="submit">Rechercher</Button>
      </form>
      {jobs.error ? (
        <ErrorState error={jobs.error} onRetry={jobs.reload} />
      ) : !jobs.data ? (
        <div className="panel">
          <SkeletonRows rows={3} />
        </div>
      ) : jobs.data.content.length === 0 ? (
        filtered ? (
          <EmptyState
            title="Aucune offre ne correspond"
            action={
              <Button variant="ghost" onClick={() => apply({ keyword: '', location: '', contractType: '' })}>
                Effacer les filtres
              </Button>
            }
          >
            Essayez une autre ville ou retirez un filtre.
          </EmptyState>
        ) : (
          <EmptyState title="Aucune offre publiée pour l’instant">Revenez plus tard : les nouvelles offres apparaîtront ici.</EmptyState>
        )
      ) : (
        <div aria-busy={jobs.loading} style={{ opacity: jobs.loading ? 0.6 : 1 }}>
          <p className="muted" aria-live="polite">
            {pluralize(jobs.data.totalElements, 'offre')}
          </p>
          <JobList jobs={jobs.data.content} audience={audience} companyName={company.name} source="careers" />
          <Pager page={page} totalPages={jobs.data.totalPages} onPage={(next) => apply({}, next)} label="Pagination des offres" />
        </div>
      )}
    </section>
  );
}
