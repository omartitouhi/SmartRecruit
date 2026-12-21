import { COMPANY_SIZE_LABEL, hostOf, NETWORK_LABEL, NETWORKS } from '../../lib/companyPage';
import type { CompanyPublic, SocialNetwork } from '../../types';

/** Tracés sur une grille 24 × 24, comme ceux de la barre latérale. */
const ICON: Record<'size' | 'year' | 'website' | SocialNetwork, string> = {
  size: 'M16 20v-1a4 4 0 00-4-4H8a4 4 0 00-4 4v1M10 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM20 20v-1a3.5 3.5 0 00-2.5-3.3',
  year: 'M4 7a2 2 0 012-2h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2zM4 10h16M8 3v4M16 3v4',
  website: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  linkedin: 'M4 4h16v16H4zM8 11v5M8 8h.01M12 16v-5M12 13c0-2.5 4-2.5 4 0v3',
  facebook: 'M14 21v-8h3l.5-3H14V8.5C14 7.5 14.5 7 15.5 7H18V4h-3c-2.5 0-4 1.5-4 4v2H8v3h3v8',
  instagram: 'M7 3h10a4 4 0 014 4v10a4 4 0 01-4 4H7a4 4 0 01-4-4V7a4 4 0 014-4zM12 8a4 4 0 100 8 4 4 0 000-8zM17 7h.01',
  x: 'M4 4l16 16M20 4L4 20',
  youtube: 'M5 6h14a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2zM10 9.5v5l4.5-2.5z',
  github: 'M9 20c-4 1.5-4-2-6-2.5M15 21v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 00-1.3-3.2 4.2 4.2 0 00-.1-3.2s-1.1-.3-3.5 1.3a12 12 0 00-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 00-.1 3.2A4.6 4.6 0 004 9.5c0 4.6 2.700 5.700 5.5 6-.6.6-.6 1.2-.5 2V21',
};

function Icon({ name }: { name: keyof typeof ICON }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON[name]} />
    </svg>
  );
}

/** FE-COMP-12 — effectif, année de création, site et réseaux ; rien si l'entreprise n'a rien renseigné. */
export function CompanyFacts({ company }: { company: CompanyPublic }) {
  const { size, foundedYear, website, socialLinks = {} } = company;
  const networks = NETWORKS.filter((n) => socialLinks[n]);
  if (!size && !foundedYear && !website && !networks.length) return null;
  return (
    <section className="panel" aria-labelledby="facts-title">
      <h2 className="panel__title" id="facts-title">
        En bref
      </h2>
      <dl className="company-facts">
        {size && (
          <div>
            <dt>
              <Icon name="size" /> Effectif
            </dt>
            <dd>{COMPANY_SIZE_LABEL[size] ?? size}</dd>
          </div>
        )}
        {foundedYear && (
          <div>
            <dt>
              <Icon name="year" /> Création
            </dt>
            <dd>{foundedYear}</dd>
          </div>
        )}
        {website && (
          <div>
            <dt>
              <Icon name="website" /> Site
            </dt>
            <dd>
              <a className="text-link" href={website} target="_blank" rel="noopener noreferrer">
                {hostOf(website)}
              </a>
            </dd>
          </div>
        )}
      </dl>
      {networks.length > 0 && (
        <ul className="company-networks" aria-label="Réseaux sociaux">
          {networks.map((n) => (
            <li key={n}>
              <a className="text-link" href={socialLinks[n]} target="_blank" rel="noopener noreferrer">
                <Icon name={n} /> {NETWORK_LABEL[n]}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
