import { useState } from 'react';
import { Link } from 'react-router-dom';
import { eventsApi } from '../../api/events';
import { Button } from '../../components/ui/Button';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { formatDateTimeLong, pluralize } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { RecruitmentEvent } from '../../types';

/** FE-EVT-01 : événements de recrutement à venir, inscription et liste d'attente. */
export function EventsPage() {
  useDocumentTitle('Événements');
  const notify = useToast();
  const events = useAsync(() => eventsApi.upcoming(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(event: RecruitmentEvent) {
    setBusy(event.id);
    setError(null);
    try {
      const updated = event.myPlace ? await eventsApi.unregister(event.id) : await eventsApi.register(event.id);
      events.setData((list) => (list ?? []).map((e) => (e.id === updated.id ? updated : e)));
      notify(
        updated.myPlace === 'REGISTERED'
          ? 'Votre place est réservée.'
          : updated.myPlace === 'WAITING'
            ? 'Vous êtes en liste d’attente : nous vous préviendrons si une place se libère.'
            : 'Inscription annulée.',
      );
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Événements</h1>
          <p className="page-head__text">Job datings et rencontres avec les entreprises.</p>
        </div>
      </header>
      {error && <Alert tone="error">{error}</Alert>}
      {events.error ? (
        <ErrorState error={events.error} onRetry={events.reload} />
      ) : !events.data ? (
        <SkeletonRows rows={3} />
      ) : events.data.length === 0 ? (
        <EmptyState title="Aucun événement à venir">Les prochaines rencontres organisées par les entreprises apparaîtront ici.</EmptyState>
      ) : (
        <div className="stack stack--lg">
          {events.data.map((e) => {
            const left = e.capacity - e.registered;
            return (
              <article key={e.id} className="panel" aria-labelledby={`event-${e.id}`}>
                <h2 className="panel__title" id={`event-${e.id}`}>
                  {e.title}
                </h2>
                <p className="panel__sub">
                  <Link className="text-link" to={`/candidate/companies/${e.companyId}`}>
                    {e.companyName}
                  </Link>
                  {' · '}
                  <time dateTime={e.startsAt}>{formatDateTimeLong(e.startsAt)}</time>
                </p>
                <div className="stack">
                  <p>{[e.location, e.online && 'En ligne'].filter(Boolean).join(' · ')}</p>
                  {e.description && <p style={{ whiteSpace: 'pre-line' }}>{e.description}</p>}
                  {e.onlineUrl && (
                    <p>
                      <a className="text-link" href={e.onlineUrl} target="_blank" rel="noopener noreferrer">
                        Rejoindre en ligne
                      </a>
                    </p>
                  )}
                  {e.jobIds.length > 0 && (
                    <p className="detail-actions">
                      {e.jobIds.map((id, i) => (
                        <Link key={id} className="text-link" to={`/candidate/jobs/${id}`}>
                          Offre présentée {e.jobIds.length > 1 ? i + 1 : ''}
                        </Link>
                      ))}
                    </p>
                  )}
                  <div className="detail-actions">
                    {e.myPlace === 'REGISTERED' ? (
                      <Tag tone="green">Place réservée</Tag>
                    ) : e.myPlace === 'WAITING' ? (
                      <Tag tone="yellow">En liste d’attente</Tag>
                    ) : left > 0 ? (
                      <Tag tone="blue">{pluralize(left, 'place restante', 'places restantes')}</Tag>
                    ) : (
                      <Tag tone="grey">Complet</Tag>
                    )}
                    <Button variant={e.myPlace ? 'ghost' : 'primary'} loading={busy === e.id} disabled={busy !== null} onClick={() => toggle(e)} aria-describedby={`event-${e.id}`}>
                      {e.myPlace ? 'Se désinscrire' : left > 0 ? 'S’inscrire' : 'Rejoindre la liste d’attente'}
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
