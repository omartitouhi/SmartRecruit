import { Link, useParams } from 'react-router-dom';
import { testsApi } from '../../api/jobExtras';
import { CodeEditor } from '../../components/code/CodeEditor';
import { CodeBlock } from '../../components/code/RunOutcomes';
import { EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { CODE_LANGUAGE_LABEL, VERDICT_LABEL } from '../../lib/code';
import { pluralize } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { ReviewedExercise } from '../../types';

/** FE-CODE-03 : le code rendu par un candidat, avec le résultat de chaque cas caché. */
export function CodeReviewPage() {
  useDocumentTitle('Code du candidat');
  const { jobId = '', candidateId = '' } = useParams();
  const work = useAsync(() => testsApi.submissions(jobId, candidateId), [jobId, candidateId]);
  return (
    <div className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to={`/recruiter/jobs/${jobId}/candidates`}>Classement des candidats</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Code du candidat</span>
      </nav>
      <h1 className="page-head__title">Code du candidat</h1>
      {work.error ? (
        <ErrorState error={work.error} onRetry={work.reload} />
      ) : !work.data ? (
        <PageSkeleton />
      ) : work.data.length === 0 ? (
        <EmptyState title="Ce test n’a pas d’exercice de code" />
      ) : (
        work.data.map((e, i) => <Reviewed key={e.exerciseId} number={i + 1} exercise={e} />)
      )}
    </div>
  );
}

function Reviewed({ number, exercise }: { number: number; exercise: ReviewedExercise }) {
  const passed = exercise.cases.filter((c) => c.verdict === 'PASSED').length;
  return (
    <section className="panel stack exercise">
      <header className="exercise__head">
        <h2 className="panel__title">
          Exercice {number}. <span translate="no">{exercise.title}</span>
        </h2>
        <span className="muted">{pluralize(exercise.points, 'point')}</span>
      </header>
      {exercise.language === null || exercise.code === null ? (
        <p className="muted">Le candidat n’a pas répondu à cet exercice.</p>
      ) : (
        <>
          <p>
            <span className="cell-strong">{CODE_LANGUAGE_LABEL[exercise.language]}</span>
            {exercise.cases.length > 0 && (
              <span className="muted">
                {' '}
                · {passed} sur {pluralize(exercise.cases.length, 'cas caché réussi', 'cas cachés réussis')}
              </span>
            )}
          </p>
          <CodeEditor language={exercise.language} label={`Code rendu, exercice ${number}`} value={exercise.code} readOnly />
          <ol className="run-outcomes">
            {exercise.cases.map((c, i) => (
              <li key={i} className="run-outcome">
                <details>
                  <summary className="run-outcome__head">
                    <span className="cell-strong">Cas {i + 1}</span>
                    <Tag tone={c.verdict === 'PASSED' ? 'green' : 'red'}>{VERDICT_LABEL[c.verdict]}</Tag>
                    <span className="muted">{c.durationMs} ms</span>
                  </summary>
                  <div className="run-outcome__body">
                    {c.input && <CodeBlock label="Entrée">{c.input}</CodeBlock>}
                    <CodeBlock label="Résultat attendu">{c.expected}</CodeBlock>
                    <CodeBlock label="Résultat affiché">{c.output}</CodeBlock>
                  </div>
                </details>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
