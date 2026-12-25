import { useEffect, useRef, type ReactNode } from 'react';
import type { PracticeReport } from '../../api/coaching';
import { formatDateTime, pluralize, scoreBand } from '../../lib/format';
import { PRACTICE_CRITERION, PRACTICE_DIFFICULTY, PRACTICE_TYPE } from '../../lib/practice';
import { framingAdvice, speakingPace } from '../../lib/videoPractice';
import { Tag } from '../ui/Tag';
import { FeedbackList } from './FeedbackList';

function progress(score: number, previous: number) {
  const gap = score - previous;
  if (!gap) return 'Même note que la dernière fois.';
  return gap > 0 ? `${pluralize(gap, 'point')} de plus que la dernière fois.` : `${pluralize(-gap, 'point')} de moins que la dernière fois.`;
}

/** Bilan d'une simulation (AI-INT-04) : la note, ce qu'il faut corriger d'abord, puis le détail. `actions` : sous la note. */
export function PracticeReportView({ report, actions }: { report: PracticeReport; actions: ReactNode }) {
  const { score, exchanges, priorities, criteria } = report;
  const band = scoreBand(score);
  const framing = framingAdvice(exchanges);
  const pace = speakingPace(exchanges);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);

  return (
    <div className="stack">
      <section className="panel stack" aria-labelledby="report-title">
        <h2 className="panel__title" id="report-title" ref={title} tabIndex={-1}>
          Votre bilan
        </h2>
        <p className="detail-score">
          <span className="serif">{score}</span>
          <span className="muted"> / 100</span> <Tag tone={band.tone}>{band.label}</Tag>
        </p>
        <p>
          <span>{PRACTICE_TYPE[report.type].label}</span> · <span>{PRACTICE_DIFFICULTY[report.difficulty].label}</span> ·{' '}
          <span className="muted">{formatDateTime(report.createdAt)}</span>
        </p>
        {report.previousScore !== null && <p>{progress(score, report.previousScore)}</p>}
        <p className="muted">Note indicative, sur le contenu de vos réponses. Une IA peut se tromper : gardez ce qui vous aide.</p>
        <div className="detail-actions">{actions}</div>
      </section>

      <section className="panel" aria-labelledby="plan-title">
        <h2 className="panel__title" id="plan-title">
          À corriger en priorité
        </h2>
        {priorities.length === 0 ? (
          <p>Rien d’important à corriger : essayez une difficulté plus élevée.</p>
        ) : (
          <ol className="practice-plan">
            {priorities.map(({ criterion, exchange, recurring }) => {
              const { label, fix, exercise } = PRACTICE_CRITERION[criterion];
              return (
                <li key={criterion}>
                  <h3 className="practice-plan__title">
                    <span>{label}</span> {recurring && <Tag tone="yellow">Déjà à corriger la dernière fois</Tag>}
                  </h3>
                  <p>{fix}</p>
                  <p>
                    <strong>Exercice :</strong> <span>{exercise}</span>
                  </p>
                  <p>
                    <strong>Réponse à refaire :</strong> <span translate="no">{exchanges[exchange].question}</span>
                  </p>
                </li>
              );
            })}
          </ol>
        )}
        {report.skillsToReview.length > 0 && (
          <>
            <h3 className="detail-sub">Compétences à réviser</h3>
            <ul className="tag-list">
              {report.skillsToReview.map((skill) => (
                <li key={skill}>
                  <Tag>{skill}</Tag>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="panel chart" aria-labelledby="criteria-title">
        <h2 className="panel__title" id="criteria-title">
          Ce que montrent vos réponses
        </h2>
        <p className="muted">Nombre de questions où chaque point est réussi, relances comprises.</p>
        <ul className="hbars hbars--practice">
          {criteria.map(({ criterion, met, total, previousMet, previousTotal }) => (
            <li key={criterion} className="hbars__row">
              <span className="hbars__label">{PRACTICE_CRITERION[criterion].label}</span>
              <span className="hbars__track">
                <span className="practice-meter" aria-hidden="true">
                  <span className="hbars__bar" style={{ width: `${(met / total) * 100}%` }} />
                </span>
                <span className="hbars__value">{`${met} sur ${total}`}</span>
                {previousTotal !== null && <span className="muted">{`${previousMet} sur ${previousTotal} la dernière fois`}</span>}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {(framing || pace) && (
        <section className="panel" aria-labelledby="presence-title">
          <h2 className="panel__title" id="presence-title">
            À l’image et à l’oral
          </h2>
          <p className="muted">Des conseils pratiques, qui ne comptent pas dans la note.</p>
          <ul className="career">
            {pace && (
              <li>
                {pace.advice} <span className="muted">({pace.wordsPerMinute} mots par minute)</span>
              </li>
            )}
            {framing?.map((advice) => <li key={advice}>{advice}</li>)}
            {framing?.length === 0 && <li>Cadrage, lumière et arrière-plan : rien à changer.</li>}
          </ul>
        </section>
      )}

      {exchanges.map(({ question, followUp, answer, score: mark, strengths, improvements }, i) => (
        <section key={i} className="panel" aria-label={`Réponse ${i + 1}`}>
          <h2 className="panel__title" translate="no">
            {question}
          </h2>
          <Tag tone={scoreBand(mark).tone}>{mark}/100</Tag> {followUp && <Tag>Relance</Tag>}
          {answer && (
            <details className="cover-letter">
              <summary>Votre réponse</summary>
              <p className="cover-letter__text" translate="no">
                {answer}
              </p>
            </details>
          )}
          {strengths.length > 0 && <FeedbackList title="Points forts" items={strengths} />}
          {improvements.length > 0 && <FeedbackList title="À améliorer" items={improvements} />}
        </section>
      ))}
    </div>
  );
}
