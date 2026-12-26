const SCALE = [1, 2, 3, 4, 5];

/** Note de 1 à 5 étoiles. */
export function RatingField({ name, label, value, onChange, error }: {
  name: string;
  label: string;
  value: number | undefined;
  onChange: (value: number) => void;
  error?: string;
}) {
  return (
    <fieldset className="fieldset rating" aria-describedby={error ? `rating-${name}` : undefined}>
      <legend className="field__label">{label}</legend>
      <div className="rating__scale">
        {SCALE.map((n) => (
          <label key={n} className="rating__star" data-on={n <= (value ?? 0) || undefined}>
            <input type="radio" name={`rating-${name}`} checked={value === n} onChange={() => onChange(n)} />
            <span aria-hidden="true">★</span>
            <span className="visually-hidden">{n} sur 5</span>
          </label>
        ))}
      </div>
      {error && (
        <span className="field__error" id={`rating-${name}`} role="alert">
          {error}
        </span>
      )}
    </fieldset>
  );
}
