import { EMPTY_TESTIMONIAL, MAX_TESTIMONIALS, TESTIMONIAL_TEXT_MAX } from '../../lib/companyPage';
import type { CompanyTestimonial } from '../../types';
import { Button } from '../ui/Button';
import { TextAreaField, TextField } from '../ui/Field';

/** FE-COMP-15 — témoignages de l'équipe, 10 au plus. */
export function TestimonialsEditor({ values, onChange, errors }: {
  values: CompanyTestimonial[];
  onChange: (values: CompanyTestimonial[]) => void;
  /** Toutes les erreurs du formulaire : `testimonials` et `testimonials[0].name`… */
  errors: Record<string, string>;
}) {
  const update = (index: number, patch: Partial<CompanyTestimonial>) =>
    onChange(values.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  return (
    <div className="stack">
      {values.map((t, i) => (
        <fieldset key={i} className="fieldset testimonial-editor">
          <legend className="field__label">Témoignage {i + 1}</legend>
          <div className="form-row">
            <TextField label="Prénom et nom" value={t.name} maxLength={100} onChange={(e) => update(i, { name: e.target.value })} error={errors[`testimonials[${i}].name`]} />
            <TextField label="Poste" value={t.jobTitle} maxLength={100} onChange={(e) => update(i, { jobTitle: e.target.value })} error={errors[`testimonials[${i}].jobTitle`]} />
          </div>
          <TextAreaField label="Ce que cette personne raconte" rows={3} value={t.text} maxLength={TESTIMONIAL_TEXT_MAX} onChange={(e) => update(i, { text: e.target.value })} error={errors[`testimonials[${i}].text`]} />
          <span>
            <Button variant="quiet" aria-label={`Retirer le témoignage ${i + 1}`} onClick={() => onChange(values.filter((_, other) => other !== i))}>
              Retirer
            </Button>
          </span>
        </fieldset>
      ))}
      <span>
        <Button variant="ghost" disabled={values.length >= MAX_TESTIMONIALS} onClick={() => onChange([...values, EMPTY_TESTIMONIAL])}>
          Ajouter un témoignage
        </Button>
      </span>
      {errors.testimonials && (
        <span className="field__error" role="alert">
          {errors.testimonials}
        </span>
      )}
    </div>
  );
}
