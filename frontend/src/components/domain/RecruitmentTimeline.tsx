import { currentStep, isClosed } from '../../lib/recruitment';
import type { ApplicationStatus, RecruitmentStep } from '../../types';

/**
 * FE-JOB-22 — étapes annoncées par l'offre. Avec le statut d'une candidature, l'étape en cours est mise en avant ;
 * après un refus ou un retrait, le parcours s'affiche fermé.
 */
export function RecruitmentTimeline({ steps, status, vertical = false }: {
  steps: RecruitmentStep[];
  status?: ApplicationStatus | null;
  /** Colonne étroite (détail d'une candidature). */
  vertical?: boolean;
}) {
  const current = status ? currentStep(steps, status) : null;
  const closed = Boolean(status && isClosed(status));
  return (
    <>
      {status === 'RECEIVED' && <p className="muted recruitment__note">Candidature envoyée : la première étape n’a pas encore commencé.</p>}
      {closed && (
        <p className="muted recruitment__note">
          Parcours terminé : {status === 'REJECTED' ? 'candidature non retenue' : 'candidature retirée'}.
        </p>
      )}
      <ol className={`recruitment${vertical ? ' recruitment--vertical' : ''}`} data-closed={closed || undefined} aria-label="Étapes du recrutement">
        {steps.map((step, i) => {
          const state = current === null ? 'todo' : i < current ? 'done' : i === current ? 'current' : 'todo';
          return (
            <li key={i} className="recruitment__step" data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
              <span className="recruitment__num" aria-hidden="true">
                {state === 'done' ? '✓' : i + 1}
              </span>
              <span className="recruitment__text">
                <span className="recruitment__name">{step.name}</span>
                {step.duration && <span className="muted">{step.duration}</span>}
                {state === 'current' && <span className="recruitment__now">Étape en cours</span>}
                {state === 'done' && <span className="visually-hidden">Étape passée</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </>
  );
}
