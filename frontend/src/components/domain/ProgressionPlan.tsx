import { useState } from 'react';
import { coachingApi, type LearningGoal } from '../../api/coaching';
import { toUiError } from '../../lib/errors';
import { Button } from '../ui/Button';
import { Alert } from '../ui/States';
import { Tag } from '../ui/Tag';

export const PRIORITY = {
  HIGH: { label: 'Priorité haute', tone: 'red' },
  MEDIUM: { label: 'Priorité moyenne', tone: 'yellow' },
  LOW: { label: 'Priorité basse', tone: 'grey' },
} as const;

/** FE-REC-03 : compétences manquantes par priorité, avec leurs pistes ; chargé à la demande. */
export function ProgressionPlan({ candidateId, jobId }: { candidateId: string; jobId: string }) {
  const [goals, setGoals] = useState<LearningGoal[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setGoals(await coachingApi.plan(candidateId, jobId));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setLoading(false);
    }
  }

  if (!goals) {
    return (
      <div className="stack" style={{ marginTop: 'var(--space-4)' }}>
        <span>
          <Button variant="ghost" loading={loading} onClick={load}>
            Plan de progression
          </Button>
        </span>
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    );
  }
  if (!goals.length) return <p className="muted">Aucune compétence à travailler pour cette offre.</p>;
  return (
    <ol className="career" aria-label="Plan de progression" style={{ marginTop: 'var(--space-4)' }}>
      {goals.map((goal) => (
        <li key={goal.skill}>
          <span className="cell-strong">{goal.skill}</span> <Tag tone={PRIORITY[goal.priority].tone}>{PRIORITY[goal.priority].label}</Tag>
          <p className="muted">{goal.reason}</p>
          <ul>
            {goal.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
