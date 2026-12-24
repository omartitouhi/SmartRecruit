import { useState } from 'react';
import { formatDateTimeLong, INTERVIEW_TYPE_LABEL } from '../../lib/format';
import type { Application } from '../../types';
import { InterviewEvaluationPanel } from './InterviewEvaluationPanel';

/** BE-PIPE-03 : les entretiens des tours précédents ; l'équipe y retrouve les évaluations de chacun. */
export function PastInterviews({ application, team = false }: { application: Application; team?: boolean }) {
  const [opened, setOpened] = useState<number[]>([]);
  if (!application.pastInterviews?.length) return null;
  return (
    <>
      <h3 className="detail-sub">Entretiens précédents</h3>
      <ul className="past-interviews">
        {application.pastInterviews.map((p) => {
          const label = (
            <>
              <span className="cell-strong">{p.stageName ?? (p.type ? INTERVIEW_TYPE_LABEL[p.type] : `Entretien ${p.round}`)}</span>
              <span className="muted"> · {formatDateTimeLong(p.scheduledAt)}</span>
            </>
          );
          return (
            <li key={p.round}>
              {team ? (
                <details onToggle={(e) => e.currentTarget.open && setOpened((rounds) => (rounds.includes(p.round) ? rounds : [...rounds, p.round]))}>
                  <summary>{label}</summary>
                  {opened.includes(p.round) && <InterviewEvaluationPanel applicationId={application.id} round={p.round} evaluable={false} readOnly />}
                </details>
              ) : (
                label
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
