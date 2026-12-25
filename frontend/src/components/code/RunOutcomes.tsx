import { RUN_STATUS_LABEL } from '../../lib/code';
import type { RunOutcome } from '../../types';
import { Tag } from '../ui/Tag';

export function CodeBlock({ label, children }: { label: string; children: string }) {
  return (
    <div className="code-block">
      <span className="field__label">{label}</span>
      <pre tabIndex={0} aria-label={label} translate="no">
        {children || ' '}
      </pre>
    </div>
  );
}

/** Ce que le programme a affiché, exemple par exemple. */
export function RunOutcomes({ outcomes, cases, title = 'Exemple' }: {
  outcomes: RunOutcome[];
  cases: { input: string; expected?: string }[];
  title?: string;
}) {
  return (
    <ol className="run-outcomes" role="status">
      {outcomes.map((o, i) => (
        <li key={i} className="run-outcome">
          <p className="run-outcome__head">
            <span className="cell-strong">
              {title} {i + 1}
            </span>
            {o.passed === null ? (
              <Tag tone={o.status === 'OK' ? 'blue' : 'red'}>{RUN_STATUS_LABEL[o.status]}</Tag>
            ) : o.passed ? (
              <Tag tone="green">Réussi</Tag>
            ) : (
              <Tag tone="red">{o.status === 'OK' ? 'Résultat différent' : RUN_STATUS_LABEL[o.status]}</Tag>
            )}
            <span className="muted">{o.durationMs} ms</span>
          </p>
          <div className="run-outcome__body">
            {cases[i]?.input && <CodeBlock label="Entrée">{cases[i].input}</CodeBlock>}
            {o.passed === false && cases[i]?.expected !== undefined && <CodeBlock label="Résultat attendu">{cases[i].expected}</CodeBlock>}
            <CodeBlock label="Résultat affiché">{o.stdout}</CodeBlock>
            {o.stderr && <CodeBlock label="Erreurs">{o.stderr}</CodeBlock>}
          </div>
        </li>
      ))}
    </ol>
  );
}
