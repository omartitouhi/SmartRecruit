import type { CSSProperties, ReactNode } from 'react';
import { formatDate, formatScore, scoreBand } from '../../lib/format';
import type { MatchScore } from '../../types';

/**
 * Le cœur de SmartRecruit : un score toujours accompagné de son explication, critère par critère
 * (DATA_MODEL.md §4.1). Chaque barre montre la contribution rapportée au poids du critère.
 */
export function ScoreBreakdown({ match, compact = false, showExplanations = true }: {
  match: MatchScore;
  compact?: boolean;
  showExplanations?: boolean;
}) {
  return (
    <div className={`score-breakdown${compact ? ' score-breakdown--compact' : ''}`}>
      <ScoreCap match={match} compact={compact} />
      {match.criteria.map((c, i) => {
        const max = c.weight * 100;
        // No data for this criterion: ai-service gives it no weight and says why.
        const evaluated = max > 0;
        const ratio = max > 0 ? Math.min(1, c.contribution / max) : 0;
        return (
          <div className="criterion" key={c.label}>
            <div>
              <div className="criterion__label">{c.label}</div>
              <div className="criterion__weight">{evaluated ? `Poids ${Math.round(c.weight * 100)} %` : 'Non évalué'}</div>
            </div>
            <div
              className="meter"
              role="meter"
              aria-label={evaluated ? `${c.label} : ${formatScore(c.contribution)} sur ${formatScore(max)}` : `${c.label} : non évalué`}
              aria-valuemin={0}
              aria-valuemax={evaluated ? max : 100}
              aria-valuenow={c.contribution}
            >
              <div className="meter__fill" style={{ width: `${ratio * 100}%`, '--i': i } as CSSProperties} />
            </div>
            <div className="criterion__points">
              {evaluated ? formatScore(c.contribution) : '—'}
              {evaluated && !compact && <small> / {Math.round(max)}</small>}
            </div>
            {showExplanations && <p className="criterion__text">{c.explanation}</p>}
          </div>
        );
      })}
      <ScoreEngine match={match} />
    </div>
  );
}

/** BE-FAIR-01 — ce qui a calculé le score, et quand ; rien pour un score plus ancien. */
function ScoreEngine({ match }: { match: MatchScore }) {
  if (!match.engine) return null;
  return (
    <p className="score-engine muted">
      {match.engine === 'llm' ? 'Calculé par un modèle de langage' : 'Calculé par des règles fixes, sans modèle de langage'}
      {match.model && ` (${match.model})`}
      {match.computedAt && ` · ${formatDate(match.computedAt)}`}
    </p>
  );
}

/**
 * AI-MATCH-05 — une compétence obligatoire de l'offre manque : le score est plafonné (49/100) et la ou les
 * compétences sont nommées. Rien n'est affiché sinon.
 */
export function ScoreCap({ match, compact = false }: { match: MatchScore; compact?: boolean }) {
  const missing = match.missingMandatorySkills ?? [];
  if (!missing.length) return null;
  const capped = match.uncappedScore !== undefined && match.uncappedScore > match.score;
  const skills = missing.join(', ');
  const plural = missing.length > 1;
  return (
    <p className="score-cap alert alert--warning" role="note">
      <span className="score-cap__badge">
        {capped ? `Plafonné à ${formatScore(match.cappedAt ?? match.score)}/100` : 'Compétence obligatoire manquante'}
      </span>
      <span>
        {compact
          ? `${plural ? 'Obligatoires manquantes' : 'Obligatoire manquante'} : ${skills}`
          : `${plural ? 'Compétences obligatoires absentes' : 'Compétence obligatoire absente'} de votre profil : ${skills}.` +
            (capped ? ` Sans ce plafond, le score serait de ${formatScore(match.uncappedScore ?? match.score)}.` : '')}
      </span>
    </p>
  );
}

/** Ligne du score total : « 78,5 / 100 · libellé » avec une action optionnelle à droite. */
export function ScoreTotal({ score, label, action }: { score: number; label: ReactNode; action?: ReactNode }) {
  return (
    <div className="score-total">
      <span className="score-total__value">{formatScore(score)}</span>
      <span className="score-total__label">/ 100 · {label}</span>
      {action && <span className="score-total__action">{action}</span>}
    </div>
  );
}

/** Score compact pour les tableaux et listes. */
export function ScoreChip({ score }: { score: number | null | undefined }) {
  if (score === null || score === undefined) return <span className="muted">—</span>;
  return (
    <span className={`score-chip score-chip--${scoreBand(score).tone}`}>
      {formatScore(score)}
      <small>/100</small>
    </span>
  );
}
