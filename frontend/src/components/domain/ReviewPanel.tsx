import { useState, type FormEvent } from 'react';
import { reviewsApi } from '../../api/reviews';
import { toUiError } from '../../lib/errors';
import { formatInt } from '../../lib/format';
import { REVIEW_COMMENT_MAX, REVIEW_CRITERIA, REVIEW_STATUS } from '../../lib/reviews';
import type { MyReview, ReviewCriterion, ReviewRatings } from '../../types';
import { Button } from '../ui/Button';
import { TextAreaField } from '../ui/Field';
import { Alert } from '../ui/States';
import { Tag } from '../ui/Tag';
import { useToast } from '../ui/toast';

const SCALE = [1, 2, 3, 4, 5];

/** FE-COMP-06 — « Donner mon avis » sur une candidature terminée, puis l'état de cet avis. */
export function ReviewPanel({ applicationId, companyName, review, onPosted }: {
  applicationId: string;
  companyName: string;
  /** Avis déjà donné pour cette candidature. */
  review: MyReview | undefined;
  onPosted: (review: MyReview) => void;
}) {
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const [ratings, setRatings] = useState<Partial<ReviewRatings>>({});
  const [comment, setComment] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (review) {
    const status = REVIEW_STATUS[review.status];
    return (
      <>
        <h3 className="detail-sub">Mon avis</h3>
        <p>
          <Tag tone={status.tone}>{status.label}</Tag>
        </p>
        <p className="reviews__comment">{review.comment}</p>
        {review.status === 'PENDING' && <p className="muted">Il apparaîtra, sans votre nom, une fois relu par l’administration.</p>}
        {review.moderationReason && <p className="muted">Motif : {review.moderationReason}</p>}
      </>
    );
  }

  if (!open) {
    return (
      <>
        <h3 className="detail-sub">Votre avis compte</h3>
        <p className="muted">Comment s’est passé ce recrutement chez {companyName} ? Votre avis est anonyme.</p>
        <span>
          <Button variant="ghost" onClick={() => setOpen(true)}>
            Donner mon avis
          </Button>
        </span>
      </>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    for (const { key } of REVIEW_CRITERIA) if (!ratings[key]) found[key] = 'Choisissez une note.';
    if (!comment.trim()) found.comment = 'Quelques mots aident les autres candidats.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setFormError(null);
    try {
      onPosted(await reviewsApi.post(applicationId, { ratings: ratings as ReviewRatings, comment: comment.trim() }));
      notify('Avis envoyé : il sera publié après modération.');
    } catch (err) {
      const ui = toUiError(err);
      setErrors(ui.fieldErrors);
      setFormError(ui.message);
      setSaving(false);
    }
  }

  const rate = (key: ReviewCriterion, value: number) => {
    setRatings((r) => ({ ...r, [key]: value }));
    setErrors(({ [key]: _fixed, ...others }) => others);
  };

  return (
    <form className="form" onSubmit={submit} noValidate aria-labelledby="review-title">
      <h3 className="detail-sub" id="review-title">
        Votre avis sur {companyName}
      </h3>
      {REVIEW_CRITERIA.map(({ key, label }) => (
        <fieldset key={key} className="fieldset rating" aria-describedby={errors[key] ? `rating-${key}` : undefined}>
          <legend className="field__label">{label}</legend>
          <div className="rating__scale">
            {SCALE.map((n) => (
              <label key={n} className="rating__star" data-on={n <= (ratings[key] ?? 0) || undefined}>
                <input type="radio" name={`rating-${key}`} checked={ratings[key] === n} onChange={() => rate(key, n)} />
                <span aria-hidden="true">★</span>
                <span className="visually-hidden">{n} sur 5</span>
              </label>
            ))}
          </div>
          {errors[key] && (
            <span className="field__error" id={`rating-${key}`} role="alert">
              {errors[key]}
            </span>
          )}
        </fieldset>
      ))}
      <TextAreaField
        label="Commentaire"
        rows={4}
        maxLength={REVIEW_COMMENT_MAX}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        hint={`Publié sans votre nom : ne citez personne. ${formatInt(comment.length)} / ${formatInt(REVIEW_COMMENT_MAX)} caractères.`}
        error={errors.comment}
      />
      {formError && <Alert tone="error">{formError}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={saving}>
          Envoyer mon avis
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
