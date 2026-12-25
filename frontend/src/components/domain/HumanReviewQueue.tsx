import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/context';
import { candidatesApi, fullName } from '../../api/candidates';
import { fairnessApi } from '../../api/fairness';
import { jobsApi } from '../../api/jobs';
import { toUiError } from '../../lib/errors';
import { OUTCOME, REVIEW_ANSWER_MAX } from '../../lib/fairness';
import { formatDate, formatInt } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import type { HumanReviewOutcome, TeamHumanReview } from '../../types';
import { Button } from '../ui/Button';
import { SelectField, TextAreaField } from '../ui/Field';
import { ScoreChip } from '../ui/ScoreBreakdown';
import { Alert, ErrorState, SkeletonRows } from '../ui/States';
import { ApplicationStatusTag, Tag } from '../ui/Tag';
import { useToast } from '../ui/toast';

interface Item {
  review: TeamHumanReview;
  jobTitle: string;
  candidate: string;
}

async function load(jobId: string): Promise<Item[]> {
  const reviews = await fairnessApi.reviews(jobId || undefined);
  const titles = new Map<string, Promise<string>>();
  const title = (id: string) => {
    if (!titles.has(id)) titles.set(id, jobsApi.get(id).then((j) => j.title, () => 'Offre indisponible'));
    return titles.get(id)!;
  };
  return Promise.all(
    reviews.map(async (review) => ({
      review,
      jobTitle: await title(review.jobId),
      candidate: review.anonymous ? 'Candidat anonyme' : await candidatesApi.getCandidate(review.candidateId).then(fullName, () => 'Profil indisponible'),
    })),
  );
}

/** FE-FAIR-03 — les demandes de revue humaine reçues par l'entreprise, à traiter d'abord. */
export function HumanReviewQueue({ jobId, onAnswered }: { jobId: string; onAnswered: () => void }) {
  const items = useAsync(() => load(jobId), [jobId]);
  const waiting = (items.data ?? []).filter((i) => !i.review.answeredAt);
  const done = (items.data ?? []).filter((i) => i.review.answeredAt);

  return (
    <section className="panel" aria-labelledby="reviews-title">
      <h2 className="panel__title" id="reviews-title">
        Revues humaines à traiter
      </h2>
      <p className="panel__sub">Des candidats demandent qu’une personne relise leur score ou un refus. Votre explication leur est envoyée.</p>
      {items.error ? (
        <ErrorState error={items.error} onRetry={items.reload} />
      ) : !items.data ? (
        <SkeletonRows rows={2} />
      ) : (
        <>
          {waiting.length === 0 && <p className="muted">Aucune demande en attente.</p>}
          <ul className="human-reviews">
            {waiting.map((item) => (
              <ReviewItem
                key={item.review.id}
                item={item}
                onAnswered={() => {
                  items.reload();
                  onAnswered();
                }}
              />
            ))}
          </ul>
          {done.length > 0 && (
            <details>
              <summary className="text-link">{`Demandes traitées (${done.length})`}</summary>
              <ul className="human-reviews">
                {done.map((item) => (
                  <ReviewItem key={item.review.id} item={item} />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

function ReviewItem({ item: { review, jobTitle, candidate }, onAnswered }: { item: Item; onAnswered?: () => void }) {
  const notify = useToast();
  const { account } = useAuth();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<HumanReviewOutcome | ''>('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<{ outcome?: string; message?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const choices = (Object.keys(OUTCOME) as HumanReviewOutcome[]).filter(
    (o) => (o !== 'REOPENED' || review.applicationStatus === 'REJECTED') && (o !== 'SCORE_SET_ASIDE' || review.score !== null),
  );

  async function answer() {
    const found = {
      ...(outcome ? {} : { outcome: 'Choisissez une décision.' }),
      ...(message.trim() ? {} : { message: 'Expliquez votre décision au candidat.' }),
    };
    setErrors(found);
    if (!outcome || !message.trim()) return;
    setBusy(true);
    try {
      await fairnessApi.answer(review.id, outcome, message.trim());
      notify('Réponse envoyée au candidat.');
      onAnswered?.();
    } catch (err) {
      setErrors({ form: toUiError(err).message });
      setBusy(false);
    }
  }

  return (
    <li aria-label={`Demande de ${candidate}`}>
      <p className="human-review__head">
        <Link className="cell-strong text-link" to={`/recruiter/jobs/${review.jobId}/candidates?id=${review.applicationId}`}>
          {candidate}
        </Link>
        <span>{jobTitle}</span>
        <ScoreChip score={review.score} />
        <ApplicationStatusTag status={review.applicationStatus} />
        <span className="muted">{formatDate(review.requestedAt)}</span>
      </p>
      <p className="human-review__text">{review.reason ?? <span className="muted">Aucune précision du candidat.</span>}</p>
      {review.outcome ? (
        <p className="human-review__text">
          <Tag tone={OUTCOME[review.outcome].tone}>{OUTCOME[review.outcome].label}</Tag> {review.message}
        </p>
      ) : !open ? (
        <span>
          <Button variant="ghost" onClick={() => setOpen(true)}>
            Répondre
          </Button>
        </span>
      ) : (
        <div className="stack">
          {review.decidedBy && review.decidedBy === account?.id && (
            <Alert tone="warning">Vous avez vous-même refusé cette candidature : mieux vaut qu’un collègue la relise.</Alert>
          )}
          <SelectField
            label="Votre décision"
            placeholder="Choisir"
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as HumanReviewOutcome | '')}
            options={choices.map((o) => ({ value: o, label: OUTCOME[o].choice }))}
            error={errors.outcome}
          />
          <TextAreaField
            label="Explication pour le candidat"
            rows={4}
            maxLength={REVIEW_ANSWER_MAX}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            hint={`Dites ce que vous avez relu et pourquoi. ${formatInt(message.length)} / ${formatInt(REVIEW_ANSWER_MAX)} caractères.`}
            error={errors.message}
          />
          {errors.form && <Alert tone="error">{errors.form}</Alert>}
          <div className="detail-actions">
            <Button loading={busy} onClick={answer}>
              Envoyer la réponse
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              Annuler
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
