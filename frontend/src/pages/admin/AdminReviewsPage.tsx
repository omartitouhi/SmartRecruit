import { useState } from 'react';
import { Link } from 'react-router-dom';
import { companiesApi } from '../../api/companies';
import { reviewsApi, type ReviewQueue } from '../../api/reviews';
import { Button } from '../../components/ui/Button';
import { SelectField, TextField } from '../../components/ui/Field';
import { Pager } from '../../components/ui/Pager';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Stars } from '../../components/ui/Stars';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { companyPath } from '../../lib/audience';
import { toUiError } from '../../lib/errors';
import { formatDate, pluralize } from '../../lib/format';
import { REVIEW_CRITERIA, REVIEW_REASON_MAX, REVIEW_STATUS } from '../../lib/reviews';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { ModeratedReview } from '../../types';

const QUEUES: { value: ReviewQueue; label: string }[] = [
  { value: 'PENDING', label: 'À relire' },
  { value: 'REPORTED', label: 'Signalés' },
  { value: 'PUBLISHED', label: 'Publiés' },
  { value: 'HIDDEN', label: 'Masqués' },
];

/** BE-COMP-06 : relire les avis avant publication, et ceux que des utilisateurs signalent. */
export function AdminReviewsPage() {
  useDocumentTitle('Modération des avis');
  const [queue, setQueue] = useState<ReviewQueue>('PENDING');
  const [page, setPage] = useState(0);
  const reviews = useAsync(async () => {
    const found = await reviewsApi.queue(queue, page);
    // application-service only knows the id of the company; its name is a bonus.
    const ids = [...new Set(found.content.map((r) => r.companyId))];
    const names = await Promise.all(ids.map((id) => companiesApi.get(id).then((c) => c.name, () => null)));
    return { ...found, names: new Map(ids.map((id, i) => [id, names[i]])) };
  }, [queue, page]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Modération des avis</h1>
          <p className="page-head__text">
            Un avis n’est visible qu’une fois publié. Masquez ceux qui visent une personne ou n’ont aucun lien avec le recrutement.
          </p>
        </div>
        {reviews.data && <p className="muted">{pluralize(reviews.data.totalElements, 'avis', 'avis')}</p>}
      </header>

      <div className="toolbar panel">
        <SelectField
          label="Afficher"
          value={queue}
          onChange={(e) => {
            setQueue(e.target.value as ReviewQueue);
            setPage(0);
          }}
          options={QUEUES}
        />
      </div>

      <div style={{ marginTop: 'var(--space-4)' }}>
        {reviews.error ? (
          <ErrorState error={reviews.error} onRetry={reviews.reload} />
        ) : !reviews.data ? (
          <div className="panel">
            <SkeletonRows rows={4} />
          </div>
        ) : reviews.data.content.length === 0 ? (
          <EmptyState title="Aucun avis dans cette liste">
            {queue === 'PENDING' ? 'Tout est relu : les nouveaux avis arriveront ici.' : 'Changez de liste pour voir les autres avis.'}
          </EmptyState>
        ) : (
          <>
            <ul className="moderation" aria-busy={reviews.loading}>
              {reviews.data.content.map((review) => (
                <ReviewCard key={review.id} review={review} companyName={reviews.data?.names.get(review.companyId) ?? 'Entreprise'} onDone={reviews.reload} />
              ))}
            </ul>
            <Pager page={page} totalPages={reviews.data.totalPages} onPage={setPage} />
          </>
        )}
      </div>
    </div>
  );
}

function ReviewCard({ review, companyName, onDone }: { review: ModeratedReview; companyName: string; onDone: () => void }) {
  const notify = useToast();
  const [hiding, setHiding] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = REVIEW_STATUS[review.status];

  async function decide(next: 'PUBLISHED' | 'HIDDEN') {
    setBusy(true);
    setError(null);
    try {
      await reviewsApi.moderate(review.id, next, reason);
      notify(next === 'PUBLISHED' ? 'Avis publié.' : 'Avis masqué.');
      setBusy(false);
      setHiding(false);
      onDone();
    } catch (err) {
      setError(toUiError(err).message);
      setBusy(false);
    }
  }

  return (
    <li className="panel" aria-label={`Avis sur ${companyName}`}>
      <p className="reviews__head">
        <Link className="cell-strong text-link" to={companyPath(review.companyId)}>
          {companyName}
        </Link>
        <Tag tone={status.tone}>{status.label}</Tag>
        <span className="muted">{formatDate(review.createdAt)}</span>
      </p>
      {review.reportedAt && (
        <Alert tone="warning" title="Signalé">
          {review.reportReason}
        </Alert>
      )}
      <p className="reviews__comment" translate="no">{review.comment}</p>
      <dl className="reviews__criteria">
        {REVIEW_CRITERIA.map(({ key, label }) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              <Stars value={review.ratings[key]} />
            </dd>
          </div>
        ))}
      </dl>
      {review.moderationReason && <p className="muted">Motif : {review.moderationReason}</p>}
      {hiding && (
        <TextField
          label="Motif (facultatif)"
          value={reason}
          maxLength={REVIEW_REASON_MAX}
          onChange={(e) => setReason(e.target.value)}
          hint="L’auteur de l’avis le verra."
          autoFocus
        />
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        {hiding ? (
          <>
            <Button variant="danger" loading={busy} onClick={() => decide('HIDDEN')}>
              Masquer l’avis
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setHiding(false)}>
              Annuler
            </Button>
          </>
        ) : (
          <>
            {(review.status !== 'PUBLISHED' || review.reportedAt) && (
              <Button loading={busy} onClick={() => decide('PUBLISHED')}>
                {review.status === 'PUBLISHED' ? 'Garder publié' : 'Publier'}
              </Button>
            )}
            {review.status !== 'HIDDEN' && (
              <Button variant="danger" disabled={busy} onClick={() => setHiding(true)}>
                Masquer…
              </Button>
            )}
          </>
        )}
      </div>
    </li>
  );
}
