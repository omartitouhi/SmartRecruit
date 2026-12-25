import { videoEmbedUrl } from '../../lib/companyPage';
import { initials } from '../../lib/format';
import type { CompanyPublic } from '../../types';
import { BenefitsList } from './BenefitsList';
import { CompanyFacts } from './CompanyFacts';
import { CompanyGallery } from './CompanyGallery';
import { CompanyStack } from './CompanyStack';

/** Logo, nom, slogan et secteur d'une entreprise : le titre de sa page. */
export function CompanyHeading({ company }: { company: CompanyPublic }) {
  const { name, sector, tagline, logoUrl } = company;
  return (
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
  );
}

/** Ce qu'une entreprise dit d'elle-même (FE-COMP-11 à 16) ; une partie vide n'apparaît pas. */
export function CompanyPresentation({ company, compare = false }: {
  company: CompanyPublic;
  /** Signale les technologies présentes dans le profil du candidat connecté. */
  compare?: boolean;
}) {
  const { name, description, benefits = [], photos = [], values = [], testimonials = [], technologies = [] } = company;
  const video = videoEmbedUrl(company.videoUrl);
  return (
    <>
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

      <CompanyFacts company={company} />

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

      <CompanyStack technologies={technologies} compare={compare} />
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
    </>
  );
}
