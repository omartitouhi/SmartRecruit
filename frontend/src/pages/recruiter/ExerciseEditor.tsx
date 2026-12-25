import { useRef, useState } from 'react';
import { testsApi } from '../../api/jobExtras';
import { CodeEditor } from '../../components/code/CodeEditor';
import { CodeBlock } from '../../components/code/RunOutcomes';
import { Button } from '../../components/ui/Button';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { Alert } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { CODE_LANGUAGE_LABEL, CODE_LANGUAGES, DEFAULT_STARTER, INPUT_HELP, RUN_STATUS_LABEL, sameOutput } from '../../lib/code';
import { toUiError } from '../../lib/errors';
import type { CodeLanguage, ExerciseDefinition, RunOutcome } from '../../types';

const MAX_CASES = 20;

/** FE-CODE-02 : un exercice de code et ses cas de test, vérifiés avec la solution de l'entreprise. */
export function ExerciseEditor({ number, exercise, onChange, onRemove, locked }: {
  number: number;
  exercise: ExerciseDefinition;
  onChange: (exercise: ExerciseDefinition) => void;
  onRemove: () => void;
  locked: boolean;
}) {
  const [shown, setShown] = useState<CodeLanguage>(exercise.languages[0] ?? 'PYTHON');
  const language = exercise.languages.includes(shown) ? shown : (exercise.languages[0] ?? 'PYTHON');
  const [solutions, setSolutions] = useState<Partial<Record<CodeLanguage, string>>>({});
  const [outcomes, setOutcomes] = useState<RunOutcome[] | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { cases } = exercise;
  const latest = useRef(exercise);
  latest.current = exercise;

  function patch(change: Partial<ExerciseDefinition>) {
    onChange({ ...exercise, ...change });
  }

  function setCases(next: ExerciseDefinition['cases']) {
    setOutcomes(null);
    patch({ cases: next });
  }

  async function check() {
    setRunning(true);
    setError(null);
    setOutcomes(null);
    try {
      const results = await testsApi.tryOut(language, solutions[language] ?? DEFAULT_STARTER[language], cases.map((c) => c.input));
      // Changed while the code ran: these results are about other cases.
      if (latest.current.cases !== cases) return;
      // An empty expected output is filled in; a written one is compared, never replaced.
      const filled = cases.map((c, i) => (!c.expected.trim() && results[i].status === 'OK' ? { ...c, expected: results[i].stdout } : c));
      onChange({ ...latest.current, cases: filled });
      setOutcomes(results.map((r, i) => ({ ...r, passed: r.status === 'OK' && sameOutput(r.stdout, filled[i].expected) })));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <fieldset className="fieldset exercise">
      <legend className="field__label">Exercice de code {number}</legend>
      <div className="form-row exercise__title-row">
        <TextField label="Titre de l’exercice" maxLength={150} value={exercise.title} onChange={(e) => patch({ title: e.target.value })} />
        <TextField label="Points" type="number" min={1} max={20} value={exercise.points || ''} onChange={(e) => patch({ points: Number(e.target.value) })} hint="Une question vaut 1 point." />
      </div>
      <TextAreaField
        label="Énoncé"
        rows={5}
        maxLength={5000}
        value={exercise.statement}
        onChange={(e) => patch({ statement: e.target.value })}
        hint="Décrivez l’entrée que le programme reçoit et le résultat qu’il doit afficher."
      />
      <div className="field" role="group" aria-label="Langages au choix du candidat">
        <span className="field__label">Langages au choix du candidat</span>
        <div className="check-row">
          {CODE_LANGUAGES.map((l) => (
            <label key={l} className="check">
              <input
                type="checkbox"
                checked={exercise.languages.includes(l)}
                onChange={(e) => patch({ languages: CODE_LANGUAGES.filter((x) => (x === l ? e.target.checked : exercise.languages.includes(x))) })}
              />
              {CODE_LANGUAGE_LABEL[l]}
            </label>
          ))}
        </div>
      </div>

      <h3 className="exercise__subtitle">Cas de test</h3>
      <p className="field__hint">Le candidat voit les exemples. Les cas cachés donnent la note, et il ne les voit jamais.</p>
      <ol className="case-list">
        {cases.map((c, i) => {
          const set = (change: Partial<typeof c>) => setCases(cases.map((x, at) => (at === i ? { ...x, ...change } : x)));
          const outcome = outcomes?.[i];
          return (
            <li key={i} className="case" role="group" aria-label={`Cas ${i + 1}`}>
              <TextAreaField label="Entrée" className="textarea textarea--code" rows={2} maxLength={20_000} value={c.input} onChange={(e) => set({ input: e.target.value })} />
              <TextAreaField label="Résultat attendu" className="textarea textarea--code" rows={2} maxLength={20_000} value={c.expected} onChange={(e) => set({ expected: e.target.value })} />
              <div className="case__foot">
                <label className="check">
                  <input type="checkbox" checked={!c.hidden} onChange={(e) => set({ hidden: !e.target.checked })} />
                  Montrer au candidat comme exemple
                </label>
                {outcome && (
                  <Tag tone={outcome.passed ? 'green' : 'red'}>
                    {outcome.passed ? 'Réussi' : outcome.status === 'OK' ? 'Résultat différent' : RUN_STATUS_LABEL[outcome.status]}
                  </Tag>
                )}
                {cases.length > 1 && (
                  <Button variant="quiet" onClick={() => setCases(cases.filter((_, at) => at !== i))}>
                    Retirer le cas
                  </Button>
                )}
              </div>
              {outcome && !outcome.passed && (
                <CodeBlock label={outcome.stderr ? 'Erreurs de votre solution' : 'Votre solution affiche'}>{outcome.stderr || outcome.stdout}</CodeBlock>
              )}
            </li>
          );
        })}
      </ol>
      {cases.length < MAX_CASES && (
        <span>
          <Button variant="quiet" onClick={() => setCases([...cases, { input: '', expected: '', hidden: true }])}>
            Ajouter un cas
          </Button>
        </span>
      )}

      {!locked && (
        <details className="own-input">
          <summary>Vérifier les cas avec votre solution</summary>
          <div className="stack">
            {exercise.languages.length > 1 && (
              <SelectField label="Langage de la solution" value={language} onChange={(e) => setShown(e.target.value as CodeLanguage)} options={exercise.languages.map((l) => ({ value: l, label: CODE_LANGUAGE_LABEL[l] }))} />
            )}
            <p className="muted">{INPUT_HELP[language]} Votre solution n’est pas enregistrée.</p>
            <CodeEditor language={language} label={`Votre solution, exercice ${number}`} value={solutions[language] ?? DEFAULT_STARTER[language]} onChange={(code) => setSolutions((s) => ({ ...s, [language]: code }))} />
            <span>
              <Button variant="ghost" loading={running} onClick={() => void check()}>
                Lancer sur tous les cas
              </Button>
            </span>
            <p className="field__hint">Les résultats attendus laissés vides sont remplis avec ce que votre solution affiche.</p>
            {error && <Alert tone="error">{error}</Alert>}
          </div>
        </details>
      )}
      <details className="own-input">
        <summary>Code de départ (facultatif)</summary>
        <div className="stack">
          {exercise.languages.map((l) => (
            <div key={l} className="field">
              <span className="field__label">{CODE_LANGUAGE_LABEL[l]}</span>
              <CodeEditor
                language={l}
                label={`Code de départ ${CODE_LANGUAGE_LABEL[l]}, exercice ${number}`}
                value={exercise.starters[l] ?? ''}
                readOnly={locked}
                onChange={(code) => patch({ starters: { ...exercise.starters, [l]: code } })}
              />
            </div>
          ))}
        </div>
      </details>
      <span>
        <Button variant="quiet" onClick={onRemove}>
          Retirer l’exercice
        </Button>
      </span>
    </fieldset>
  );
}
