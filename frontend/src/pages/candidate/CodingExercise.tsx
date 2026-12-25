import { useEffect, useState } from 'react';
import { testsApi } from '../../api/jobExtras';
import { CodeEditor } from '../../components/code/CodeEditor';
import { CodeBlock, RunOutcomes } from '../../components/code/RunOutcomes';
import { Button } from '../../components/ui/Button';
import { SelectField, TextAreaField } from '../../components/ui/Field';
import { Alert } from '../../components/ui/States';
import { CODE_LANGUAGE_LABEL, INPUT_HELP } from '../../lib/code';
import { toUiError } from '../../lib/errors';
import { starterOf, type ExerciseDraft } from '../../lib/exercises';
import { pluralize } from '../../lib/format';
import type { CodeLanguage, OpenExercise, RunOutcome } from '../../types';

/** FE-CODE-01 : énoncé, éditeur, essai sur les exemples ou sur une entrée libre. */
export function CodingExercise({ jobId, number, exercise, draft, onChange, disabled }: {
  jobId: string;
  number: number;
  exercise: OpenExercise;
  draft: ExerciseDraft;
  onChange: (draft: ExerciseDraft) => void;
  disabled: boolean;
}) {
  const { language } = draft;
  const code = draft.code[language] ?? starterOf(exercise, language);
  const [ownInput, setOwnInput] = useState('');
  const [running, setRunning] = useState<'examples' | 'own' | null>(null);
  const [shown, setShown] = useState<{ outcomes: RunOutcome[]; cases: { input: string; expected?: string }[]; title: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Results of another language would be read as those of the code on screen.
  useEffect(() => {
    setShown(null);
    setError(null);
  }, [language]);

  async function run(kind: 'examples' | 'own') {
    setRunning(kind);
    setError(null);
    setShown(null);
    try {
      const outcomes = await testsApi.run(jobId, { exerciseId: exercise.id, language, code }, kind === 'own' ? ownInput : undefined);
      setShown(kind === 'own' ? { outcomes, cases: [{ input: ownInput }], title: 'Essai' } : { outcomes, cases: exercise.examples, title: 'Exemple' });
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setRunning(null);
    }
  }

  const titleId = `exercise-${exercise.id}`;
  return (
    <section className="exercise" aria-labelledby={titleId}>
      <header className="exercise__head">
        <h2 className="panel__title" id={titleId}>
          Exercice {number}. <span translate="no">{exercise.title}</span>
        </h2>
        <span className="muted">{pluralize(exercise.points, 'point')}</span>
      </header>
      <p className="exercise__statement" translate="no">
        {exercise.statement}
      </p>
      {exercise.examples.map((example, i) => (
        <div key={i} className="example-pair" role="group" aria-label={`Exemple ${i + 1}`}>
          {example.input && <CodeBlock label={`Exemple ${i + 1}, entrée`}>{example.input}</CodeBlock>}
          <CodeBlock label={`Exemple ${i + 1}, résultat attendu`}>{example.expected}</CodeBlock>
        </div>
      ))}
      <div className="exercise__bar">
        <SelectField
          label="Langage"
          value={language}
          disabled={disabled || running !== null}
          onChange={(e) => onChange({ ...draft, language: e.target.value as CodeLanguage })}
          options={exercise.languages.map((l) => ({ value: l, label: CODE_LANGUAGE_LABEL[l] }))}
        />
        <p className="muted">{INPUT_HELP[language]}</p>
      </div>
      <CodeEditor
        language={language}
        label={`Votre code, exercice ${number}`}
        value={code}
        readOnly={disabled}
        onChange={(text) => onChange({ ...draft, code: { ...draft.code, [language]: text } })}
      />
      <div className="detail-actions">
        {exercise.examples.length > 0 && (
          <Button variant="ghost" loading={running === 'examples'} disabled={disabled || running !== null} onClick={() => void run('examples')}>
            Lancer sur les exemples
          </Button>
        )}
      </div>
      <details className="own-input">
        <summary>Essayer avec une autre entrée</summary>
        <div className="stack">
          <TextAreaField label="Entrée du programme" className="textarea textarea--code" rows={3} maxLength={20_000} value={ownInput} onChange={(e) => setOwnInput(e.target.value)} />
          <span>
            <Button variant="ghost" loading={running === 'own'} disabled={disabled || running !== null} onClick={() => void run('own')}>
              Lancer avec cette entrée
            </Button>
          </span>
        </div>
      </details>
      {error && <Alert tone="error">{error}</Alert>}
      {shown && <RunOutcomes {...shown} />}
      <p className="field__hint">Votre note dépend de {pluralize(exercise.hiddenCount, 'cas caché', 'cas cachés')}, différents des exemples.</p>
    </section>
  );
}
