import { useState, type CSSProperties, type FormEvent } from 'react';
import { applicationsApi } from '../../api/applications';
import { useAuth } from '../../auth/context';
import { toUiError } from '../../lib/errors';
import { OPINION_MAX, RECOMMENDATIONS, recommendationLabel } from '../../lib/evaluation';
import { formatDateTime, formatInt, formatScore, pluralize } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import type { EvaluationRecommendation, InterviewEvaluation } from '../../types';
import { Button } from '../ui/Button';
import { TextAreaField } from '../ui/Field';
import { Alert, SkeletonRows } from '../ui/States';
import { Tag } from '../ui/Tag';
import { useToast } from '../ui/toast';
import { Stars } from '../ui/Stars';

type Scores = Record<string, number>;

const toneOf = (id: EvaluationRecommendation) => RECOMMENDATIONS.find((r) => r.id === id)!.tone;

/**
 * FE-INT-03 — grille d'évaluation d'entretien (BE-INT-03) : chaque recruteur note les critères de l'étape de 1 à 5, donne son
 * avis et une recommandation ; la synthèse de l'équipe montre les moyennes et les avis. Jamais visible du candidat.
 */
export function InterviewEvaluationPanel({ applicationId, round, evaluable, readOnly, suggestion }: {
  applicationId: string;
  /** Tour d'entretiens précédent (BE-PIPE-03) ; absent pour le tour en cours. */
  round?: number;
  /** Entretien confirmé ou passé : la grille peut être remplie. */
  evaluable: boolean;
  /** Admin : synthèse en lecture seule. */
  readOnly?: boolean;
  /** Début d'avis tiré des notes de l'IA : le recruteur le corrige avant d'enregistrer. */
  suggestion?: string;
}) {
  const { account } = useAuth();
  const notify = useToast();
  const summary = useAsync(() => (round ? applicationsApi.evaluations(applicationId, round) : applicationsApi.evaluations(applicationId)), [applicationId, round]);
  // A criterion removed from the grid keeps its average, but can no longer be scored.
  const criteria = (summary.data?.criteria ?? []).filter((c) => c.current !== false);
  const headingId = `evaluation-${applicationId}${round ? `-${round}` : ''}`;
  const mine = summary.data?.evaluations.find((e) => e.authorId === account?.id) ?? null;
  const [editing, setEditing] = useState(false);
  const [scores, setScores] = useState<Scores>({});
  const [opinion, setOpinion] = useState('');
  const [recommendation, setRecommendation] = useState<EvaluationRecommendation | null>(null);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function start(from: InterviewEvaluation | null) {
    setScores(Object.fromEntries(Object.entries(from?.scores ?? {}).filter(([key]) => criteria.some((c) => c.key === key))));
    setOpinion(from?.opinion ?? suggestion ?? '');
    setRecommendation(from?.recommendation ?? null);
    setIssues({});
    setError(null);
    setEditing(true);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (criteria.some((c) => !scores[c.key])) next.scores = 'Notez chaque critère de 1 à 5.';
    if (!opinion.trim()) next.opinion = 'Donnez votre avis sur l’entretien.';
    if (!recommendation) next.recommendation = 'Choisissez une recommandation.';
    setIssues(next);
    if (Object.keys(next).length || !recommendation) return;
    setBusy(true);
    setError(null);
    try {
      await applicationsApi.saveEvaluation(applicationId, {
        scores,
        opinion: opinion.trim(),
        recommendation,
      });
      summary.setData(await applicationsApi.evaluations(applicationId));
      setEditing(false);
      notify('Évaluation enregistrée.');
    } catch (err) {
      const ui = toUiError(err);
      setIssues(ui.fieldErrors);
      setError(ui.message);
    } finally {
      setBusy(false);
    }
  }

  const data = summary.data;
  return (
    <section className="evaluation" aria-labelledby={headingId}>
      <h3 className="detail-sub" id={headingId}>
        Synthèse de l’équipe
        {data && data.count > 0 && <span className="muted"> · {pluralize(data.count, 'évaluation')}</span>}
      </h3>

      {summary.error ? (
        <Alert tone="error" action={<Button variant="ghost" onClick={summary.reload}>Réessayer</Button>}>
          {summary.error.message}
        </Alert>
      ) : summary.loading && !data ? (
        <SkeletonRows rows={3} />
      ) : !data || data.count === 0 ? (
        <p className="muted">Aucune évaluation pour l’instant.</p>
      ) : (
        <>
          <p className="evaluation__overall">
            {data.overallAverage !== null && (
              <span>
                <Stars value={data.overallAverage} /> <span className="cell-strong">{formatScore(data.overallAverage)} / 5</span>{' '}
                <span className="muted">en moyenne</span>
              </span>
            )}
            {RECOMMENDATIONS.filter((r) => data.recommendations[r.id] > 0).map((r) => (
              <Tag key={r.id} tone={r.tone}>
                {r.label} · {data.recommendations[r.id]}
              </Tag>
            ))}
          </p>
          <div className="evaluation__criteria">
            {data.criteria.map((c, i) => (
              <div key={c.key} className="evaluation__criterion">
                <span>{c.label}</span>
                <div
                  className="meter"
                  role="meter"
                  aria-label={`${c.label} : ${c.average === null ? 'non noté' : `${formatScore(c.average)} sur 5`}`}
                  aria-valuemin={0}
                  aria-valuemax={5}
                  aria-valuenow={c.average ?? 0}
                >
                  <div className="meter__fill" style={{ width: `${((c.average ?? 0) / 5) * 100}%`, '--i': i } as CSSProperties} />
                </div>
                <span className="evaluation__value">{c.average === null ? '–' : formatScore(c.average)}</span>
              </div>
            ))}
          </div>
          <ul className="notes__list">
            {data.evaluations.map((e) => (
              <li key={e.id} className="notes__item">
                <p className="notes__meta">
                  <span className="cell-strong">{e.authorId === account?.id ? 'Vous' : 'Un·e collègue'}</span>
                  <span className="muted"> · {formatDateTime(e.updatedAt)}</span> ·{' '}
                  <Tag tone={toneOf(e.recommendation)}>{recommendationLabel(e.recommendation)}</Tag>
                </p>
                <p className="notes__content">{e.opinion}</p>
              </li>
            ))}
          </ul>
        </>
      )}

      {!readOnly &&
        (!evaluable ? (
          <p className="field__hint">La grille d’évaluation s’ouvre une fois l’entretien confirmé par le candidat.</p>
        ) : editing ? (
          <form className="notes__form" onSubmit={submit} noValidate>
            <h4 className="evaluation__title">{mine ? 'Modifier mon évaluation' : 'Évaluer l’entretien'}</h4>
            <div className="evaluation__grid">
              {criteria.map((c) => (
                <div key={c.key} className="evaluation__row">
                  <span>{c.label}</span>
                  <span className="segmented" role="group" aria-label={`${c.label}, note de 1 à 5`}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        className="segmented__item"
                        aria-pressed={scores[c.key] === n}
                        aria-label={`${c.label} : ${n} sur 5`}
                        onClick={() => setScores((s) => ({ ...s, [c.key]: n }))}
                      >
                        {n}
                      </button>
                    ))}
                  </span>
                </div>
              ))}
              {issues.scores && <p className="field__error" role="alert">{issues.scores}</p>}
            </div>
            {suggestion && opinion === suggestion && !mine && <Alert tone="neutral">L’avis reprend le résumé de l’IA. Corrigez-le avec votre propre jugement.</Alert>}
            <TextAreaField
              label="Avis"
              rows={suggestion ? 10 : 3}
              maxLength={OPINION_MAX}
              value={opinion}
              onChange={(e) => {
                setOpinion(e.target.value);
                setIssues((i) => ({ ...i, opinion: '' }));
              }}
              placeholder="Points forts, réserves, points à vérifier…"
              hint={opinion ? `${formatInt(opinion.length)} / ${formatInt(OPINION_MAX)} caractères` : undefined}
              error={issues.opinion}
            />
            <div className="evaluation__row evaluation__row--stack">
              <span>Recommandation</span>
              <span className="segmented" role="group" aria-label="Recommandation">
                {RECOMMENDATIONS.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className="segmented__item"
                    aria-pressed={recommendation === r.id}
                    onClick={() => {
                      setRecommendation(r.id);
                      setIssues((i) => ({ ...i, recommendation: '' }));
                    }}
                  >
                    {r.label}
                  </button>
                ))}
              </span>
            </div>
            {issues.recommendation && <p className="field__error" role="alert">{issues.recommendation}</p>}
            <span className="detail-actions">
              <Button type="submit" loading={busy}>
                Enregistrer mon évaluation
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
                Annuler
              </Button>
            </span>
            {error && <Alert tone="error">{error}</Alert>}
          </form>
        ) : (
          <span className="detail-actions">
            <Button variant="ghost" disabled={summary.loading && !data} onClick={() => start(mine)}>
              {mine ? 'Modifier mon évaluation' : 'Évaluer l’entretien'}
            </Button>
          </span>
        ))}
    </section>
  );
}
