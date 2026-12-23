import { useState, type FormEvent } from 'react';
import { candidatesApi } from '../../api/candidates';
import { dashboardApi } from '../../api/dashboard';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { CONTRACT_LABEL, formatInt, pluralize } from '../../lib/format';
import { nameKey } from '../../lib/skills';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { ContractType, MarketCount } from '../../types';

/** FE-DASH-04 : ce que demandent les offres récentes, à comparer avec ses propres compétences. */
export function MarketPage() {
  useDocumentTitle('Tendances du marché');
  const [draft, setDraft] = useState('');
  const [place, setPlace] = useState('');
  const market = useAsync(() => dashboardApi.market(place), [place]);
  const profile = useAsync(() => candidatesApi.getMyProfile().catch(() => null), []);
  const owned = new Set((profile.data?.skills ?? []).map((s) => nameKey(s.name)));

  function search(e: FormEvent) {
    e.preventDefault();
    setPlace(draft.trim());
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Tendances du marché</h1>
          <p className="page-head__text">Les offres publiées sur SmartRecruit ces 90 derniers jours.</p>
        </div>
      </header>
      <form className="detail-actions" style={{ alignItems: 'end', marginBottom: 'var(--space-5)' }} onSubmit={search}>
        <TextField label="Ville" maxLength={100} placeholder="Toutes les villes" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <Button type="submit" variant="ghost">
          Filtrer
        </Button>
      </form>
      {market.error ? (
        <ErrorState error={market.error} onRetry={market.reload} />
      ) : !market.data ? (
        <PageSkeleton />
      ) : market.data.offers === 0 ? (
        <EmptyState title="Aucune offre récente">Essayez une autre ville ou retirez le filtre.</EmptyState>
      ) : (
        <div className="stack">
          <p className="muted">{pluralize(market.data.offers, 'offre')} prises en compte.</p>
          <Bars title="Compétences les plus demandées" counts={market.data.skills} owned={(name) => owned.has(nameKey(name))} />
          <Bars title="Contrats" counts={market.data.contracts.map((c) => ({ ...c, name: CONTRACT_LABEL[c.name as ContractType] ?? c.name }))} />
          <Bars title="Villes" counts={market.data.cities} />
        </div>
      )}
    </div>
  );
}

function Bars({ title, counts, owned }: { title: string; counts: MarketCount[]; owned?: (name: string) => boolean }) {
  const max = Math.max(1, ...counts.map((c) => c.offers));
  return (
    <section className="panel chart" aria-label={title}>
      <h2 className="panel__title">{title}</h2>
      <ul className="hbars">
        {counts.map((c) => {
          const mine = owned?.(c.name);
          return (
            <li key={c.name} className="hbars__row">
              <span className="hbars__label">{c.name}</span>
              <span className="hbars__track">
                <span className={`hbars__bar hbars__bar--${mine ? 'green' : 'blue'}`} style={{ width: `${(c.offers / max) * 100}%` }} />
                <span className="hbars__value">
                  {formatInt(c.offers)} {mine && <Tag tone="green">Dans votre profil</Tag>}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
