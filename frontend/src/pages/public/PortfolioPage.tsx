import type { ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { portfolioApi } from '../../api/portfolio';
import { EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { formatYearMonth } from '../../lib/format';
import { SECTION_LABEL } from '../../lib/portfolio';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

/** FE-USER-07 : page publique `/p/{slug}`, lisible sans compte. */
export function PortfolioPage() {
  const { slug = '' } = useParams();
  const page = useAsync(() => portfolioApi.publicPage(slug), [slug]);
  const p = page.data;
  useDocumentTitle(p ? `${p.firstName} ${p.lastName}` : 'Portfolio');

  if (page.error) {
    return (
      <div className="page page--doc">
        {page.error.status === 404 ? (
          <EmptyState title="Portfolio introuvable">Ce lien n’existe pas, ou son auteur l’a retiré.</EmptyState>
        ) : (
          <ErrorState error={page.error} onRetry={page.reload} />
        )}
      </div>
    );
  }
  if (!p) return <PageSkeleton />;

  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">
            {p.firstName} {p.lastName}
          </h1>
          {p.headline && <p className="page-head__text">{p.headline}</p>}
          {p.location && <p className="muted">{p.location}</p>}
          <p className="detail-actions">
            {p.githubUrl && <External href={p.githubUrl}>GitHub</External>}
            {p.linkedinUrl && <External href={p.linkedinUrl}>LinkedIn</External>}
            {p.websiteUrl && <External href={p.websiteUrl}>Site personnel</External>}
          </p>
        </div>
      </header>
      <div className="stack stack--lg">
        {p.about && (
          <Section title={SECTION_LABEL.ABOUT}>
            <Text>{p.about}</Text>
          </Section>
        )}
        {p.projects.length > 0 && (
          <Section title="Projets">
            {p.projects.map((project, i) => (
              <article key={i}>
                <h3 className="cell-strong">{project.url ? <External href={project.url}>{project.title}</External> : project.title}</h3>
                {project.description && <Text>{project.description}</Text>}
                <Tags values={project.technologies} />
              </article>
            ))}
          </Section>
        )}
        {Boolean(p.skills?.length) && (
          <Section title={SECTION_LABEL.SKILLS}>
            <Tags values={p.skills!} />
          </Section>
        )}
        {Boolean(p.experiences?.length) && (
          <Section title={SECTION_LABEL.EXPERIENCES}>
            {p.experiences!.map((e, i) => (
              <article key={i}>
                <h3 className="cell-strong">
                  {e.title}, {e.company}
                </h3>
                <p className="muted">
                  {formatYearMonth(e.startDate)} – {e.endDate ? formatYearMonth(e.endDate) : 'aujourd’hui'}
                </p>
                {e.description && <Text>{e.description}</Text>}
              </article>
            ))}
          </Section>
        )}
        {Boolean(p.education?.length) && (
          <Section title={SECTION_LABEL.EDUCATION}>
            {p.education!.map((e, i) => (
              <p key={i}>
                {e.degree}, {e.institution}
                {e.year ? ` (${e.year})` : ''}
              </p>
            ))}
          </Section>
        )}
        {Boolean(p.certifications?.length) && (
          <Section title={SECTION_LABEL.CERTIFICATIONS}>
            {p.certifications!.map((c, i) => (
              <p key={i}>
                {c.name}, {c.issuer}
              </p>
            ))}
          </Section>
        )}
        {Boolean(p.languages?.length) && (
          <Section title={SECTION_LABEL.LANGUAGES}>
            <Tags values={p.languages!.map((l) => (l.level && l.level !== 'NATIVE' ? `${l.language} (${l.level})` : l.language))} />
          </Section>
        )}
      </div>
    </div>
  );
}

function External({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="text-link" href={href} target="_blank" rel="noopener noreferrer nofollow">
      {children}
    </a>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel" aria-label={title}>
      <h2 className="panel__title">{title}</h2>
      <div className="stack">{children}</div>
    </section>
  );
}

const Text = ({ children }: { children: ReactNode }) => <p style={{ whiteSpace: 'pre-line' }}>{children}</p>;

function Tags({ values }: { values: string[] }) {
  return (
    <p className="detail-actions">
      {values.map((v) => (
        <Tag key={v} tone="grey">
          {v}
        </Tag>
      ))}
    </p>
  );
}
