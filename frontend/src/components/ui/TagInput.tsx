import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { Tag } from './Tag';

/** Comparaison sans casse ni accents : « ecoute » trouve « Écoute ». */
const fold = (s: string) => s.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Saisie d'une liste de mots (compétences, langues) : Entrée ou virgule pour ajouter. */
export function TagInput({ label, values, onChange, placeholder, hint, error, max = 100, suggestions = [] }: {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
  max?: number;
  /** Valeurs proposées pendant la saisie ; une valeur libre reste possible. */
  suggestions?: string[];
}) {
  const id = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState('');

  const typed = fold(draft);
  const proposed = typed
    ? suggestions.filter((s) => fold(s).includes(typed) && !values.some((v) => fold(v) === fold(s))).slice(0, 6)
    : [];

  function add(raw: string) {
    const items = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const next = [...values];
    for (const item of items) {
      if (next.length >= max) break;
      if (!next.some((v) => v.toLowerCase() === item.toLowerCase())) next.push(item);
    }
    if (next.length !== values.length) onChange(next);
    setDraft('');
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (draft.trim()) add(draft);
    } else if (e.key === 'Backspace' && !draft && values.length) {
      onChange(values.slice(0, -1));
    }
  }

  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {values.length > 0 && (
        <div className="tag-list" role="group" aria-label={`${label} ajoutées`}>
          {values.map((v) => (
            <Tag key={v} onRemove={() => onChange(values.filter((x) => x !== v))} removeLabel={`Retirer ${v}`}>
              {v}
            </Tag>
          ))}
        </div>
      )}
      <input
        id={id}
        className="input"
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          // Going to a suggestion must not add the few letters typed so far.
          if (draft.trim() && !boxRef.current?.contains(e.relatedTarget)) add(draft);
        }}
        aria-invalid={error ? true : undefined}
      />
      <div className="tag-suggestions" ref={boxRef} role="group" aria-label={`${label} : suggestions`} hidden={!proposed.length || values.length >= max}>
        {proposed.map((s) => (
          <button key={s} type="button" className="chip chip--sm" onMouseDown={(e) => e.preventDefault()} onClick={() => add(s)}>
            {s}
          </button>
        ))}
      </div>
      {hint && !error && <span className="field__hint">{hint}</span>}
      {error && (
        <span className="field__error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
