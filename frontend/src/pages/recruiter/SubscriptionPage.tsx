import { useState, type FormEvent } from 'react';
import { isOwner } from '../../api/companies';
import { subscriptionApi } from '../../api/subscription';
import { useAuth } from '../../auth/context';
import { NoCompany } from '../../components/domain/NoCompany';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { formatDate, formatDateTime, pluralize, type Tone } from '../../lib/format';
import { COMPARISON, PLAN_LABEL } from '../../lib/subscription';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { useMyCompany } from '../../lib/useCompany';
import type { ApiKey, Company, SubscriptionPlan, WebhookDelivery } from '../../types';

/** FE-SUB-01 : offre, consommation et comparaison ; clés d'API et webhook de l'entreprise. */
export function SubscriptionPage() {
  useDocumentTitle('Abonnement');
  const { account } = useAuth();
  const company = useMyCompany();
  if (company.loading) return <PageSkeleton />;
  return (
    <div className="page page--doc">
      <header className="page-head">
        <h1 className="page-head__title">Abonnement</h1>
      </header>
      {company.error ? (
        <ErrorState error={company.error} onRetry={company.reload} />
      ) : !company.data ? (
        <NoCompany />
      ) : !isOwner(company.data, account?.id) ? (
        <EmptyState title="Réservé aux propriétaires">Demandez à un propriétaire de l’entreprise de gérer l’abonnement.</EmptyState>
      ) : (
        <div className="stack stack--lg">
          <Plan company={company.data} onChange={company.setData} />
          <ApiKeys companyId={company.data.id} />
          <WebhookPanel />
        </div>
      )}
    </div>
  );
}

function Plan({ company, onChange }: { company: Company; onChange: (c: Company) => void }) {
  const notify = useToast();
  const plan = company.plan ?? 'FREE';
  const other: SubscriptionPlan = plan === 'FREE' ? 'PREMIUM' : 'FREE';
  const quota = useAsync(() => subscriptionApi.quota(), [plan]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change() {
    if (other === 'FREE' && !window.confirm('Revenir à l’offre gratuite ? Vos offres en ligne le restent, mais vous ne pourrez plus en publier au-delà de la limite.')) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await subscriptionApi.changePlan(company.id, other));
      notify(`Vous êtes passé à l’offre ${PLAN_LABEL[other]}.`);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="plan-title">
      <h2 className="panel__title" id="plan-title">
        Offre {PLAN_LABEL[plan]}
      </h2>
      {company.planSince && <p className="panel__sub">Depuis le {formatDate(company.planSince)}</p>}
      <div className="stack">
        {quota.error ? (
          <ErrorState error={quota.error} onRetry={quota.reload} />
        ) : !quota.data ? (
          <SkeletonRows rows={1} />
        ) : (
          <p>
            {quota.data.limit === null
              ? `${pluralize(quota.data.activeOffers, 'offre')} en ligne, sans limite.`
              : `${quota.data.activeOffers} / ${pluralize(quota.data.limit, 'offre')} en ligne.`}
          </p>
        )}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Comparer</th>
                {(['FREE', 'PREMIUM'] as const).map((p) => (
                  <th scope="col" key={p}>
                    {PLAN_LABEL[p]} {p === plan && <Tag tone="green">Actuelle</Tag>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPARISON.map((row) => (
                <tr key={row.feature}>
                  <th scope="row">{row.feature}</th>
                  <td>{row.FREE}</td>
                  <td>{row.PREMIUM}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div>
          <Button variant={other === 'PREMIUM' ? 'primary' : 'ghost'} loading={busy} onClick={change}>
            {other === 'PREMIUM' ? 'Passer à Premium' : 'Revenir à l’offre gratuite'}
          </Button>
          <p className="field__hint">Paiement simulé : aucune carte n’est demandée, rien n’est débité.</p>
        </div>
      </div>
    </section>
  );
}

/** Valeur montrée une seule fois, à copier. */
function Secret({ label, value }: { label: string; value: string }) {
  return (
    <Alert tone="warning" title="Copiez-la maintenant : elle ne sera plus affichée.">
      <input className="input" readOnly aria-label={label} value={value} autoFocus onFocus={(e) => e.target.select()} />
    </Alert>
  );
}

function ApiKeys({ companyId }: { companyId: string }) {
  const keys = useAsync(() => subscriptionApi.keys(companyId), [companyId]);
  const [name, setName] = useState('');
  const [created, setCreated] = useState<ApiKey | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError('Nommez la clé, par exemple « ATS ».');
    setBusy('new');
    setError(null);
    try {
      const key = await subscriptionApi.createKey(companyId, name.trim());
      setCreated(key);
      setName('');
      keys.setData((list) => [{ ...key, key: null }, ...(list ?? [])]);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  async function revoke(key: ApiKey) {
    if (!window.confirm(`Révoquer la clé « ${key.name} » ? Les outils qui l’utilisent perdront l’accès.`)) return;
    setBusy(key.id);
    setRevokeError(null);
    try {
      await subscriptionApi.revokeKey(companyId, key.id);
      keys.setData((list) => (list ?? []).filter((k) => k.id !== key.id));
      if (created?.id === key.id) setCreated(null);
    } catch (err) {
      setRevokeError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel" aria-labelledby="keys-title">
      <h2 className="panel__title" id="keys-title">
        Clés d’API
      </h2>
      <p className="panel__sub">
        Pour lire vos offres et candidatures depuis vos outils, 100 requêtes par minute au plus.{' '}
        <a className="text-link" href="/public-api.yaml" target="_blank" rel="noopener">
          Documentation OpenAPI
        </a>
      </p>
      <div className="stack">
        {keys.error ? (
          <ErrorState error={keys.error} onRetry={keys.reload} />
        ) : !keys.data ? (
          <SkeletonRows rows={2} />
        ) : keys.data.length === 0 ? (
          <p className="muted">Aucune clé.</p>
        ) : (
          <ul className="member-list">
            {keys.data.map((k) => (
              <li key={k.id} className="member">
                <span className="member__who">
                  <span className="cell-strong">{k.name}</span>
                  <span className="muted">
                    {k.prefix}… · créée le {formatDate(k.createdAt)} · {k.lastUsedAt ? `utilisée le ${formatDateTime(k.lastUsedAt)}` : 'jamais utilisée'}
                  </span>
                </span>
                <Button variant="quiet" loading={busy === k.id} disabled={busy !== null} onClick={() => revoke(k)} aria-label={`Révoquer ${k.name}`}>
                  Révoquer
                </Button>
              </li>
            ))}
          </ul>
        )}
        {revokeError && <Alert tone="error">{revokeError}</Alert>}
        {created?.key && <Secret label={`Clé ${created.name}`} value={created.key} />}
        <form className="form" onSubmit={create} noValidate>
          <TextField label="Nom de la nouvelle clé" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} error={error ?? undefined} />
          <div>
            <Button type="submit" variant="ghost" loading={busy === 'new'} disabled={busy !== null}>
              Créer une clé
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}

const DELIVERY: Record<WebhookDelivery['status'], { label: string; tone: Tone }> = {
  PENDING: { label: 'En attente', tone: 'yellow' },
  DELIVERED: { label: 'Reçu', tone: 'green' },
  FAILED: { label: 'Échec', tone: 'red' },
};

function WebhookPanel() {
  const notify = useToast();
  const hook = useAsync(() => subscriptionApi.webhook().catch((e) => (toUiError(e).status === 404 ? null : Promise.reject(e))), []);
  const deliveries = useAsync(() => subscriptionApi.deliveries(), []);
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  async function run(action: () => Promise<void>, showError = setError) {
    setBusy(true);
    setError(null);
    setRemoveError(null);
    try {
      await action();
    } catch (err) {
      showError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!/^https:\/\/\S+$/.test(url.trim())) return setError('L’adresse doit commencer par https://');
    void run(async () => {
      const saved = await subscriptionApi.setWebhook(url.trim());
      hook.setData({ ...saved, secret: null });
      setSecret(saved.secret);
      setUrl('');
    });
  }

  return (
    <section className="panel" aria-labelledby="webhook-title">
      <h2 className="panel__title" id="webhook-title">
        Webhook
      </h2>
      <p className="panel__sub">Nous appelons votre adresse à chaque nouvelle candidature et à chaque changement de statut.</p>
      {hook.error ? (
        <ErrorState error={hook.error} onRetry={hook.reload} />
      ) : hook.loading ? (
        <SkeletonRows rows={1} />
      ) : (
        <div className="stack">
          {hook.data && (
            <div className="member">
              <span className="member__who">
                <span className="cell-strong">{hook.data.url}</span>
                <span className="muted">Depuis le {formatDate(hook.data.createdAt)}</span>
              </span>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm('Supprimer ce webhook et son historique ?')) return;
                  void run(async () => {
                    await subscriptionApi.removeWebhook();
                    hook.setData(null);
                    deliveries.setData([]);
                    setSecret(null);
                    notify('Webhook supprimé.');
                  }, setRemoveError);
                }}
              >
                Supprimer
              </Button>
            </div>
          )}
          {removeError && <Alert tone="error">{removeError}</Alert>}
          {secret && <Secret label="Clé de signature du webhook" value={secret} />}
          <form className="form" onSubmit={onSubmit} noValidate>
            <TextField
              label={hook.data ? 'Remplacer l’adresse' : 'Adresse à appeler'}
              type="url"
              placeholder="https://"
              maxLength={500}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              hint={hook.data ? 'Une nouvelle adresse reçoit une nouvelle clé de signature.' : undefined}
              error={error ?? undefined}
            />
            <div>
              <Button type="submit" variant="ghost" loading={busy}>
                Enregistrer
              </Button>
            </div>
          </form>
          {Boolean(deliveries.data?.length) && (
            <div className="table-wrap">
              <table className="table">
                <caption className="visually-hidden">Derniers envois</caption>
                <thead>
                  <tr>
                    <th scope="col">Événement</th>
                    <th scope="col">Date</th>
                    <th scope="col">Résultat</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveries.data!.map((d) => (
                    <tr key={d.id}>
                      <td>{d.event === 'application.received' ? 'Nouvelle candidature' : 'Changement de statut'}</td>
                      <td className="muted nowrap">{formatDateTime(d.createdAt)}</td>
                      <td>
                        <Tag tone={DELIVERY[d.status].tone}>{DELIVERY[d.status].label}</Tag>{' '}
                        <span className="muted">
                          {[d.lastResult, d.attempts > 1 && `${d.attempts} essais`].filter(Boolean).join(' · ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
