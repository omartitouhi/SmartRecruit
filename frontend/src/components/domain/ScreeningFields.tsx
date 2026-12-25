import type { Answers } from '../../lib/screening';
import type { ScreeningQuestion } from '../../types';
import { SelectField, TextAreaField } from '../ui/Field';

/** FE-JOB-14 — questions de présélection d'une offre, posées au candidat. */
export function ScreeningFields({ questions, answers, onChange, errors = {} }: {
  questions: ScreeningQuestion[];
  answers: Answers;
  onChange: (answers: Answers) => void;
  errors?: Record<string, string | undefined>;
}) {
  return questions.map((q) => {
    const label = q.required ? q.text : `${q.text} (facultatif)`;
    const common = { value: answers[q.id] ?? '', required: q.required, error: errors[q.id] };
    const set = (answer: string) => onChange({ ...answers, [q.id]: answer });
    return q.type === 'TEXT' ? (
      <TextAreaField key={q.id} label={label} rows={2} maxLength={1000} {...common} onChange={(e) => set(e.target.value)} />
    ) : (
      <SelectField
        key={q.id}
        label={label}
        placeholder="Choisir"
        {...common}
        onChange={(e) => set(e.target.value)}
        options={q.type === 'YES_NO' ? [{ value: 'YES', label: 'Oui' }, { value: 'NO', label: 'Non' }] : q.options.map((o) => ({ value: o, label: o }))}
      />
    );
  });
}
