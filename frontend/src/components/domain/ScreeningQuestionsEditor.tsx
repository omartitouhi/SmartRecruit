import type { ScreeningQuestionRequest } from '../../api/jobs';
import { Button } from '../ui/Button';
import { SelectField, TextField } from '../ui/Field';
import { TagInput } from '../ui/TagInput';

export const MAX_SCREENING_QUESTIONS = 5;

const TYPES = [
  { value: 'YES_NO', label: 'Oui / non' },
  { value: 'CHOICE', label: 'Choix unique' },
  { value: 'TEXT', label: 'Réponse libre' },
];

/** BE-JOB-09 : questions posées au moment de postuler ; une réponse inattendue marque la candidature « hors critères ». */
export function ScreeningQuestionsEditor({ values, onChange, errors }: {
  values: ScreeningQuestionRequest[];
  onChange: (values: ScreeningQuestionRequest[]) => void;
  errors: Record<string, string>;
}) {
  const set = (index: number, patch: Partial<ScreeningQuestionRequest>) =>
    onChange(values.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  return (
    <div className="stack">
      {values.map((q, i) => {
        const answers = q.type === 'YES_NO' ? [{ value: 'YES', label: 'Oui' }, { value: 'NO', label: 'Non' }] : q.options.map((o) => ({ value: o, label: o }));
        return (
          <fieldset key={q.id ?? i} className="fieldset">
            <legend className="field__label">Question {i + 1}</legend>
            <TextField
              label="Question"
              value={q.text}
              maxLength={300}
              placeholder="Avez-vous le permis B ?"
              onChange={(e) => set(i, { text: e.target.value })}
              error={errors[`screeningQuestions[${i}].text`]}
            />
            <div className="form-row">
              <SelectField
                label="Type de réponse"
                value={q.type}
                options={TYPES}
                onChange={(e) => set(i, { type: e.target.value as ScreeningQuestionRequest['type'], expectedAnswer: null })}
              />
              {q.type !== 'TEXT' && (
                <SelectField
                  label="Réponse attendue"
                  placeholder="Aucune"
                  value={q.expectedAnswer ?? ''}
                  options={answers}
                  onChange={(e) => set(i, { expectedAnswer: e.target.value || null })}
                  hint="Jamais montrée aux candidats."
                />
              )}
            </div>
            {q.type === 'CHOICE' && (
              <TagInput
                label="Réponses proposées"
                values={q.options}
                max={10}
                onChange={(options) => set(i, { options, expectedAnswer: options.includes(q.expectedAnswer ?? '') ? q.expectedAnswer : null })}
                hint="Au moins deux. Entrée pour ajouter."
                error={errors[`screeningQuestions[${i}].options`] ?? errors[`screeningQuestions[${i}].withChoices`]}
              />
            )}
            <label className="check">
              <input type="checkbox" checked={q.required} onChange={(e) => set(i, { required: e.target.checked })} />
              Réponse obligatoire
            </label>
            <span>
              <Button variant="quiet" onClick={() => onChange(values.filter((_, at) => at !== i))} aria-label={`Retirer la question ${i + 1}`}>
                Retirer
              </Button>
            </span>
          </fieldset>
        );
      })}
      {values.length < MAX_SCREENING_QUESTIONS && (
        <span>
          <Button
            variant="ghost"
            onClick={() => onChange([...values, { text: '', type: 'YES_NO', options: [], required: true, expectedAnswer: null }])}
          >
            Ajouter une question
          </Button>
        </span>
      )}
      {errors.screeningQuestions && (
        <span className="field__error" role="alert">
          {errors.screeningQuestions}
        </span>
      )}
    </div>
  );
}
