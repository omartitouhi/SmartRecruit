import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { applicationsApi } from '../../api/applications';
import { jobsApi } from '../../api/jobs';
import { trackerApi, type TrackedStatus, type TrackedSummary } from '../../api/tracker';
import { TrackedFacts, TrackerBoard } from '../../components/domain/TrackerBoard';
import { TrackerCalendar } from '../../components/domain/TrackerCalendar';
import { TrackerStats } from '../../components/domain/TrackerStats';
import { ButtonLink } from '../../components/ui/Button';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { formatDateTimeLong, formatDay, pluralize } from '../../lib/format';
import { byDate, isOver, localDay, STATUS_OPTIONS, TRACKED_STATUS, trackedEntries, type CalendarEntry } from '../../lib/tracker';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

const VIEWS = [
  { id: 'board', label: 'Tableau' },
  { id: 'list', label: 'Liste' },
  { id: 'calendar', label: 'Calendrier' },
  { id: 'stats', label: 'Statistiques' },
] as const;
const NEXT_SHOWN = 4;

/** Entretiens confirmés des candidatures faites ici : un seul calendrier pour toute la recherche. */
async function platformEntries(): Promise<CalendarEntry[]> {
  const planned = (await applicationsApi.mine()).filter(
    (a) => a.status === 'INTERVIEW' && a.interview?.scheduledAt && (a.interview.status ?? 'CONFIRMED') === 'CONFIRMED');
  return Promise.all(planned.map(async (a) => {
    const job = await jobsApi.get(a.jobId).catch(() => null);
    const startsAt = a.interview!.scheduledAt!;
    return {
      key: a.id, kind: 'PLATFORM' as const, day: localDay(new Date(startsAt)), startsAt, title: 'Entretien',
      about: [job?.title, job?.companyName].filter(Boolean).join(' · ') || 'Candidature SmartRecruit', to: `/candidate/applications?id=${a.id}`,
    };
  }));
}

/** FE-TRACK-02 / 03 : les candidatures faites sur d'autres sites, en tableau, en liste ou dans un calendrier. */
export function TrackerPage() {
  useDocumentTitle('Mon suivi');
  const notify = useToast();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.find((v) => v.id === params.get('view'))?.id ?? 'board';
  const tracked = useAsync(() => trackerApi.list(), []);
  // A bonus: the page stays usable without them.
  const platform = useAsync(() => platformEntries().catch(() => []), []);
  const [error, setError] = useState<string | null>(null);

  const items = tracked.data ?? [];
  const entries = [...trackedEntries(items), ...(platform.data ?? [])];
  const now = new Date().toISOString();
  const today = localDay(new Date());
  const next = entries.filter((e) => (e.startsAt ? e.startsAt >= now : e.day >= today)).sort(byDate).slice(0, NEXT_SHOWN);

  async function move(id: string, status: TrackedStatus) {
    const before = items.find((t) => t.id === id);
    if (!before) return;
    const replace = (change: Partial<TrackedSummary>) =>
      tracked.setData((all) => (all ?? []).map((t) => (t.id === id ? { ...t, ...change } : t)));
    setError(null);
    replace({ status });
    try {
      const { appliedOn } = await trackerApi.move(id, status);
      replace({ status, appliedOn });
      notify(`« ${before.title} » : ${TRACKED_STATUS[status].label}`);
    } catch (err) {
      replace({ status: before.status });
      setError(toUiError(err).message);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Mon suivi</h1>
          <p className="page-head__text">Les offres où vous postulez ailleurs, sur LinkedIn ou d’autres sites. Vous seul pouvez les voir.</p>
        </div>
        {items.length > 0 && (
          <div className="detail-actions">
            {items.filter((t) => t.receivedOffer && !isOver(t.status)).length > 1 && (
              <ButtonLink variant="ghost" to="/candidate/tracker/compare">Comparer mes offres</ButtonLink>
            )}
            <ButtonLink to="/candidate/tracker/new">Ajouter une offre</ButtonLink>
          </div>
        )}
      </header>
      {error && <Alert tone="error">{error}</Alert>}
      {tracked.error ? (
        <ErrorState error={tracked.error} onRetry={tracked.reload} />
      ) : !tracked.data ? (
        <div className="panel">
          <SkeletonRows rows={4} />
        </div>
      ) : items.length === 0 ? (
        <EmptyState title="Aucune offre suivie" action={<ButtonLink to="/candidate/tracker/new">Ajouter une offre</ButtonLink>}>
          Donnez le lien ou le texte d’une offre : l’IA la range pour vous. Suivez ensuite son statut, vos notes et vos entretiens au même endroit.
        </EmptyState>
      ) : (
        <>
          {next.length > 0 && view !== 'calendar' && view !== 'stats' && (
            <section className="panel tracker-next" aria-labelledby="tracker-next">
              <h2 className="panel__title" id="tracker-next">
                À venir
              </h2>
              <ul className="tracker-next__list">
                {next.map((e) => (
                  <li key={e.key}>
                    <Link className="tracker-next__item" to={e.to}>
                      <span className="tracker-next__when">{e.startsAt ? formatDateTimeLong(e.startsAt) : formatDay(e.day)}</span>
                      <span className="tracker-next__what">{e.title}</span>
                      <span className="muted">{e.about}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="tracker-bar">
            <div className="segmented tracker-views" role="group" aria-label="Affichage">
              {VIEWS.map((v) => (
                <button key={v.id} type="button" className="segmented__item" aria-pressed={view === v.id} onClick={() => setParams({ view: v.id }, { replace: true })}>
                  {v.label}
                </button>
              ))}
            </div>
            <p className="muted">{pluralize(items.filter((t) => !isOver(t.status)).length, 'candidature en cours', 'candidatures en cours')}</p>
          </div>
          {view === 'calendar' ? (
            <TrackerCalendar entries={entries} />
          ) : view === 'stats' ? (
            <TrackerStats items={items} />
          ) : view === 'list' ? (
            <TrackerList items={items} />
          ) : (
            <TrackerBoard items={items} onMove={(id, status) => void move(id, status)} />
          )}
        </>
      )}
    </div>
  );
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function TrackerList({ items }: { items: TrackedSummary[] }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<TrackedStatus | ''>('');
  const found = items.filter((t) => (!status || t.status === status) && fold([t.title, t.company, t.location, t.source].join(' ')).includes(fold(query.trim())));
  return (
    <>
      <div className="toolbar tracker-filters">
        <label className="field">
          <span className="field__label">Rechercher</span>
          <input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">Statut</span>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value as TrackedStatus | '')}>
            <option value="">Tous</option>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {found.length === 0 ? (
        <EmptyState title="Aucune offre ne correspond">Changez la recherche ou le statut.</EmptyState>
      ) : (
        <ul className="job-list panel panel--flush">
          {found.map((t) => (
            <li key={t.id} className="job-list__item">
              <Link to={`/candidate/tracker/${t.id}`} className="job-row">
                <span className="job-row__main">
                  <span className="job-row__title">{t.title}</span>
                  <span className="muted">{[t.company, t.location, t.source].filter(Boolean).join(' · ')}</span>
                  <TrackedFacts item={t} />
                </span>
                <span className="job-row__side">
                  <Tag tone={TRACKED_STATUS[t.status].tone}>{TRACKED_STATUS[t.status].label}</Tag>
                  {t.notesCount > 0 && <span className="muted">{pluralize(t.notesCount, 'note')}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
