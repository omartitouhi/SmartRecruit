import { useState, type FormEvent } from 'react';
import { candidatesApi } from '../../api/candidates';
import { dashboardApi } from '../../api/dashboard';
import { BarList } from '../../components/charts/BarList';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { CONTRACT_LABEL, pluralize } from '../../lib/format';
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
          <div className="dash-charts dash-charts--market">
            <Bars title="Compétences les plus demandées" counts={market.data.skills} owned={(name) => owned.has(nameKey(name))} columns />
            <div className="stack">
              <Bars title="Contrats" counts={market.data.contracts.map((c) => ({ ...c, name: CONTRACT_LABEL[c.name as ContractType] ?? c.name }))} />
              <Bars title="Villes" counts={market.data.cities} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Bars({ title, counts, owned, columns }: { title: string; counts: MarketCount[]; owned?: (name: string) => boolean; columns?: boolean }) {
  return (
    <section className="panel chart" aria-label={title}>
      <h2 className="panel__title">{title}</h2>
      <p className="panel__sub">Nombre d’offres</p>
      <BarList
        columns={columns}
        items={counts.map((c) => {
          const mine = owned?.(c.name);
          return { key: c.name, label: c.name, value: c.offers, highlighted: mine, note: mine && <Tag tone="green">Dans votre profil</Tag> };
        })}
      />
    </section>
  );
}
