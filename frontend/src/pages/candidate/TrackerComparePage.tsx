import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { trackerApi, type ReceivedOffer, type TrackedSummary } from '../../api/tracker';
import { ButtonLink } from '../../components/ui/Button';
import { EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { CONTRACT_LABEL, formatDay, formatDuration, formatInt, pluralize } from '../../lib/format';
import { weeklyCommute, yearlyPay } from '../../lib/tracker';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

type Compared = TrackedSummary & { receivedOffer: ReceivedOffer };
interface Row {
  label: string;
  value: (o: ReceivedOffer, t: Compared) => number | null;
  show: (n: number) => string;
  /** Le trajet : le plus court est le meilleur. */
  lowest?: boolean;
}
const days = (n: number) => pluralize(n, 'jour');
const dinars = (n: number) => `${formatInt(n)} DT`;

const MEASURES: Row[] = [
  { label: 'Salaire net par mois', value: (o) => o.monthlySalary, show: dinars },
  { label: 'Primes nettes par an', value: (o) => o.yearlyBonus, show: dinars },
  { label: 'Total net par an', value: yearlyPay, show: dinars },
  { label: 'Télétravail par semaine', value: (o) => o.remoteDays, show: days },
  { label: 'Trajet par semaine', value: weeklyCommute, show: formatDuration, lowest: true },
  { label: 'Congés par an', value: (o) => o.leaveDays, show: days },
];
const FACTS: { label: string; show: (o: ReceivedOffer, t: Compared) => string | null }[] = [
  { label: 'Contrat', show: (_, t) => t.contractType && CONTRACT_LABEL[t.contractType] },
  { label: 'Lieu', show: (_, t) => t.location },
  { label: 'Arrivée', show: (o) => o.startOn && formatDay(o.startOn) },
  { label: 'Répondre avant le', show: (o) => o.answerBy && formatDay(o.answerBy) },
  { label: 'Autres avantages', show: (o) => o.benefits },
];

/** FE-TRACK-13 : les offres reçues côte à côte. */
export function TrackerComparePage() {
  useDocumentTitle('Comparer mes offres');
  const tracked = useAsync(() => trackerApi.list(), []);
  if (tracked.error) {
    return (
      <div className="page">
        <ErrorState error={tracked.error} onRetry={tracked.reload} />
      </div>
    );
  }
  if (!tracked.data) return <PageSkeleton />;
  const offers = tracked.data.filter((t): t is Compared => Boolean(t.receivedOffer) && (t.status === 'OFFER' || t.status === 'ACCEPTED'));

  return (
    <div className="page">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/candidate/tracker">Mon suivi</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Comparer mes offres</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Comparer mes offres</h1>
          <p className="page-head__text">Ce que chaque employeur vous propose, d’après ce que vous avez noté.</p>
        </div>
      </header>
      {offers.length === 0 ? (
        <EmptyState title="Aucune offre à comparer" action={<ButtonLink to="/candidate/tracker">Ouvrir mon suivi</ButtonLink>}>
          Passez une candidature à « Offre reçue », puis notez le salaire et les conditions proposés.
        </EmptyState>
      ) : (
        <>
          <section className="panel" aria-label="Comparaison">
            <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau, à faire défiler sur un petit écran">
              <table className="table tracker-compare">
                <thead>
                  <tr>
                    <th scope="col">Critère</th>
                    {offers.map((t) => (
                      <th key={t.id} scope="col">
                        <Link to={`/candidate/tracker/${t.id}`}>{t.company ?? t.title}</Link>
                        {t.company && <span className="muted">{t.title}</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {MEASURES.map((row) => {
                    const values = offers.map((t) => row.value(t.receivedOffer, t));
                    const known = values.filter((v) => v !== null);
                    const best = new Set(known).size > 1 ? (row.lowest ? Math.min(...known) : Math.max(...known)) : null;
                    return (
                      <CompareRow key={row.label} label={row.label}>
                        {offers.map((t, i) => (
                          <td key={t.id}>
                            {values[i] === null ? <Unknown /> : <span>{row.show(values[i])}</span>} {best !== null && values[i] === best && <Tag tone="green">Mieux</Tag>}
                          </td>
                        ))}
                      </CompareRow>
                    );
                  })}
                  {FACTS.map((row) => (
                    <CompareRow key={row.label} label={row.label}>
                      {offers.map((t) => (
                        <td key={t.id}>{row.show(t.receivedOffer, t) ?? <Unknown />}</td>
                      ))}
                    </CompareRow>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <p className="muted">Ouvrez une offre pour la compléter ou préparer sa négociation. Le trajet compte l’aller et le retour, les jours sur place.</p>
        </>
      )}
    </div>
  );
}

const Unknown = () => <span className="muted">Non précisé</span>;

function CompareRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      {children}
    </tr>
  );
}
