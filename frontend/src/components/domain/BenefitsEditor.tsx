import { BENEFIT_SUGGESTIONS, MAX_BENEFITS, sameText } from '../../lib/offerLists';
import { TagInput } from '../ui/TagInput';

/** FE-COMP-14 — avantages : catalogue suggéré en un clic, ou texte libre. */
export function BenefitsEditor({ values, onChange, hint, error }: {
  values: string[];
  onChange: (values: string[]) => void;
  hint: string;
  error?: string;
}) {
  const full = values.length >= MAX_BENEFITS;
  return (
    <div className="benefits-editor">
      <TagInput label="Avantages" values={values} onChange={onChange} placeholder="Ajouter un autre avantage" hint={hint} error={error} max={MAX_BENEFITS} />
      <div className="tag-list" role="group" aria-label="Avantages suggérés">
        {BENEFIT_SUGGESTIONS.map((benefit) => {
          const on = values.some((v) => sameText(v, benefit));
          return (
            <button
              key={benefit}
              type="button"
              className="chip chip--sm"
              aria-pressed={on}
              disabled={full && !on}
              onClick={() => onChange(on ? values.filter((v) => !sameText(v, benefit)) : [...values, benefit])}
            >
              {benefit}
            </button>
          );
        })}
      </div>
    </div>
  );
}
