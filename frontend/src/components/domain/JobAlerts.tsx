import { useState } from 'react';
import { alertsApi, type JobAlertRequest } from '../../api/jobExtras';
import { toUiError } from '../../lib/errors';
import { CONTRACT_LABEL, LEVEL_LABEL } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import type { JobAlert } from '../../types';
import { Button } from '../ui/Button';
import { ErrorState, SkeletonRows } from '../ui/States';
import { useToast } from '../ui/toast';

/** « java · Tunis · CDI » : les critères d'une alerte, faute de nom. */
const criteria = (a: JobAlertRequest | JobAlert) =>
  [
    a.keyword,
    a.skills?.join(', '),
    a.location,
    a.contractType && CONTRACT_LABEL[a.contractType],
    a.experienceLevel && LEVEL_LABEL[a.experienceLevel],
  ]
    .filter(Boolean)
    .join(' · ');

/** FE-JOB-09 : enregistre la recherche affichée ; les filtres que les alertes ne suivent pas sont annoncés. */
export function CreateAlertButton({ search, ignored }: { search: JobAlertRequest; ignored: boolean }) {
  const notify = useToast();
  const [busy, setBusy] = useState(false);
  const text = criteria(search);
  if (!text) return null;
  return (
    <Button
      variant="ghost"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await alertsApi.create(search);
          notify(`Alerte créée : ${text}.${ignored ? ' Les autres filtres n’en font pas partie.' : ''}`);
        } catch (err) {
          notify(toUiError(err).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      Créer une alerte
    </Button>
  );
}

/** Les alertes du candidat, avec leur suppression. */
export function JobAlertList() {
  const notify = useToast();
  const alerts = useAsync(() => alertsApi.list(), []);
  const [removing, setRemoving] = useState<string | null>(null);

  async function remove(id: string) {
    setRemoving(id);
    try {
      await alertsApi.remove(id);
      alerts.setData((list) => (list ?? []).filter((a) => a.id !== id));
      notify('Alerte supprimée.');
    } catch (err) {
      notify(toUiError(err).message);
    } finally {
      setRemoving(null);
    }
  }

  return (
    <section className="stack" aria-labelledby="alerts-title" style={{ marginTop: 'var(--space-6)' }}>
      <h2 className="section-title" id="alerts-title">
        Mes alertes
      </h2>
      {alerts.error ? (
        <ErrorState error={alerts.error} onRetry={alerts.reload} />
      ) : !alerts.data ? (
        <SkeletonRows rows={2} />
      ) : alerts.data.length === 0 ? (
        <p className="muted">Aucune alerte. Lancez une recherche puis « Créer une alerte » pour être prévenu des nouvelles offres.</p>
      ) : (
        <ul className="member-list">
          {alerts.data.map((alert) => (
            <li key={alert.id} className="member">
              <span className="member__who">
                <span className="cell-strong">{alert.name ?? criteria(alert)}</span>
                {alert.name && <span className="muted">{criteria(alert)}</span>}
              </span>
              <Button variant="quiet" loading={removing === alert.id} onClick={() => remove(alert.id)} aria-label={`Supprimer l’alerte ${alert.name ?? criteria(alert)}`}>
                Supprimer
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
