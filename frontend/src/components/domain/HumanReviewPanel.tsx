import { useState, type FormEvent } from 'react';
import { fairnessApi } from '../../api/fairness';
import { toUiError } from '../../lib/errors';
import { OUTCOME, REVIEW_REQUEST_MAX } from '../../lib/fairness';
import { formatDate, formatInt } from '../../lib/format';
import type { Application, HumanReview } from '../../types';
import { Button } from '../ui/Button';
import { TextAreaField } from '../ui/Field';
import { Alert } from '../ui/States';
import { Tag } from '../ui/Tag';
import { useToast } from '../ui/toast';

/** Mêmes règles que l'API : un score ou un refus à relire, une seule fois, sauf nouveau refus après la réponse. */
function canAsk(application: Application, last: HumanReview | undefined) {
  if (application.status === 'ACCEPTED' || application.status === 'WITHDRAWN') return false;
  if (!last) return application.status === 'REJECTED' || application.matchScore !== null;
  return Boolean(last.answeredAt) && application.status === 'REJECTED' && application.statusHistory.some((h) => h.changedAt > last.answeredAt!);
}

/** FE-FAIR-01 — « Demander une revue humaine », puis l'attente et la réponse du recruteur. */
export function HumanReviewPanel({ application, reviews, onAsked }: {
  application: Application;
  /** Demandes du candidat, la plus récente d'abord. */
  reviews: HumanReview[];
  onAsked: (review: HumanReview) => void;
}) {
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const last = reviews.find((r) => r.applicationId === application.id);
  const askable = canAsk(application, last);
  if (!last && !askable) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onAsked(await fairnessApi.askReview(application.id, reason));
      setOpen(false);
      setReason('');
      notify('Demande envoyée : un recruteur va relire votre candidature.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="human-review-title">
      <h3 className="detail-sub" id="human-review-title">
        Revue humaine
      </h3>
      {last && !last.answeredAt && (
        <p>
          <Tag tone="yellow">En attente</Tag> Demandée le {formatDate(last.requestedAt)}. Vous serez prévenu de la réponse.
        </p>
      )}
      {last?.answeredAt && last.outcome && (
        <>
          <p>
            <Tag tone={OUTCOME[last.outcome].tone}>{OUTCOME[last.outcome].label}</Tag> Réponse du {formatDate(last.answeredAt)}
          </p>
          <p className="human-review__text">{last.message}</p>
        </>
      )}
      {askable && !open && (
        <>
          <p className="muted">
            Le score est calculé par un programme. Si le score ou la décision vous semble injuste, demandez qu’une personne relise votre candidature.
          </p>
          <span>
            <Button variant="ghost" onClick={() => setOpen(true)}>
              Demander une revue humaine
            </Button>
          </span>
        </>
      )}
      {askable && open && (
        <form className="form" onSubmit={submit} noValidate>
          <TextAreaField
            label="Ce qui est à revoir (facultatif)"
            rows={4}
            maxLength={REVIEW_REQUEST_MAX}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            hint={`Par exemple une expérience oubliée. Lu par l’équipe de recrutement. ${formatInt(reason.length)} / ${formatInt(REVIEW_REQUEST_MAX)} caractères.`}
            autoFocus
          />
          {error && <Alert tone="error">{error}</Alert>}
          <div className="detail-actions">
            <Button type="submit" loading={saving}>
              Envoyer la demande
            </Button>
            <Button variant="ghost" disabled={saving} onClick={() => setOpen(false)}>
              Annuler
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
