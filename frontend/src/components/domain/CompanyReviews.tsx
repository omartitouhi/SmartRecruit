import { useState, type FormEvent } from 'react';
import { reviewsApi } from '../../api/reviews';
import { companyPath, loginPath, type Audience } from '../../lib/audience';
import { toUiError } from '../../lib/errors';
import { formatDate, formatScore, pluralize } from '../../lib/format';
import { REVIEW_REASON_MAX } from '../../lib/reviews';
import { useAsync } from '../../lib/useAsync';
import type { PublicReview } from '../../types';
import { Button, ButtonLink } from '../ui/Button';
import { TextField } from '../ui/Field';
import { Pager } from '../ui/Pager';
import { ErrorState, SkeletonRows } from '../ui/States';
import { Stars } from '../ui/Stars';
import { useToast } from '../ui/toast';

/** FE-COMP-06 — moyenne par critère et avis publiés d'une entreprise ; réservés aux comptes connectés. */
export function CompanyReviews({ companyId, audience }: { companyId: string; audience: Audience }) {
  return (
    <section className="detail-section" aria-labelledby="reviews-title">
      <h2 className="section-title" id="reviews-title">
        Avis de candidats
      </h2>
      {audience === 'visitor' ? (
        <div className="panel company-invite">
          <p>Les avis sont écrits par des candidats dont la candidature est terminée. Connectez-vous pour les lire.</p>
          <ButtonLink variant="ghost" to={loginPath(companyPath(companyId))}>
            Se connecter
          </ButtonLink>
        </div>
      ) : (
        <Reviews companyId={companyId} />
      )}
    </section>
  );
}

function Reviews({ companyId }: { companyId: string }) {
  const [page, setPage] = useState(0);
  const reviews = useAsync(() => reviewsApi.ofCompany(companyId, page), [companyId, page]);

  if (reviews.error) return <ErrorState error={reviews.error} onRetry={reviews.reload} />;
  if (!reviews.data) {
    return (
      <div className="panel">
        <SkeletonRows rows={2} />
      </div>
    );
  }
  const { count, overallAverage, criteria, content, totalPages } = reviews.data;
  if (!count || overallAverage === null) {
    return <p className="muted">Aucun avis publié pour l’instant. Un candidat peut en laisser un quand sa candidature est terminée.</p>;
  }
  return (
    <div className="panel" aria-busy={reviews.loading}>
      <div className="reviews__summary">
        <p className="reviews__overall">
          <span className="serif">{formatScore(overallAverage)}</span>
          <Stars value={overallAverage} />
          <span className="muted">{pluralize(count, 'avis', 'avis')}</span>
        </p>
        <dl className="reviews__criteria">
          {criteria.map((c) => (
            <div key={c.key}>
              <dt>{c.label}</dt>
              <dd>{c.average === null ? '—' : <><Stars value={c.average} /> {formatScore(c.average)}</>}</dd>
            </div>
          ))}
        </dl>
      </div>
      <ul className="reviews__list">
        {content.map((review) => (
          <Review key={review.id} review={review} />
        ))}
      </ul>
      <Pager page={page} totalPages={totalPages} onPage={setPage} label="Pagination des avis" />
    </div>
  );
}

function Review({ review }: { review: PublicReview }) {
  const notify = useToast();
  const [state, setState] = useState<'idle' | 'writing' | 'sending' | 'done'>('idle');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const marks = Object.values(review.ratings);

  async function report(e: FormEvent) {
    e.preventDefault();
    if (!reason.trim()) {
      setError('Dites en quelques mots ce qui pose problème.');
      return;
    }
    setError(undefined);
    setState('sending');
    try {
      await reviewsApi.report(review.id, reason.trim());
      setState('done');
      notify('Avis signalé : l’administration va le relire.');
    } catch (err) {
      const ui = toUiError(err);
      setError(ui.fieldErrors.reason ?? ui.message);
      setState('writing');
    }
  }

  return (
    <li>
      <p className="reviews__head">
        <Stars value={marks.reduce((a, b) => a + b, 0) / marks.length} />
        <span className="muted">{formatDate(review.createdAt)}</span>
      </p>
      <p className="reviews__comment" translate="no">{review.comment}</p>
      {state === 'idle' && (
        <Button variant="quiet" onClick={() => setState('writing')}>
          Signaler cet avis
        </Button>
      )}
      {state === 'done' && <p className="muted">Vous avez signalé cet avis.</p>}
      {(state === 'writing' || state === 'sending') && (
        <form className="form" onSubmit={report} noValidate>
          <TextField label="Motif du signalement" value={reason} maxLength={REVIEW_REASON_MAX} onChange={(e) => setReason(e.target.value)} error={error} autoFocus />
          <div className="detail-actions">
            <Button type="submit" loading={state === 'sending'}>
              Envoyer le signalement
            </Button>
            <Button variant="ghost" onClick={() => setState('idle')}>
              Annuler
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}
