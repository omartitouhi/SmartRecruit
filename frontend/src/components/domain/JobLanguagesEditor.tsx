import { useId, useState, type KeyboardEvent } from 'react';
import { MAX_LANGUAGES } from '../../lib/jobForm';
import { COMMON_LANGUAGES, LANGUAGE_LEVEL_TEXT, LANGUAGE_LEVELS, nameKey } from '../../lib/skills';
import type { JobLanguage, LanguageLevel } from '../../types';
import { Button } from '../ui/Button';

function LevelSelect({ label, value, onChange }: { label: string; value: LanguageLevel; onChange: (level: LanguageLevel) => void }) {
  return (
    <select className="select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as LanguageLevel)}>
      {LANGUAGE_LEVELS.map((l) => (
        <option key={l} value={l}>
          {LANGUAGE_LEVEL_TEXT[l]}
        </option>
      ))}
    </select>
  );
}

/** FE-JOB-20 — langues demandées par une offre, chacune avec son niveau minimum (obligatoire). */
export function JobLanguagesEditor({ values, onChange, error }: {
  values: JobLanguage[];
  onChange: (values: JobLanguage[]) => void;
  error?: string;
}) {
  const id = useId();
  const [name, setName] = useState('');
  const [minLevel, setMinLevel] = useState<LanguageLevel>('B2');
  const full = values.length >= MAX_LANGUAGES;

  function add() {
    const language = name.trim();
    if (!language) return;
    if (!full && !values.some((v) => nameKey(v.language) === nameKey(language))) onChange([...values, { language, minLevel }]);
    setName('');
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    }
  }

  return (
    <fieldset className="field skills-editor" aria-describedby={error ? `${id}-error` : `${id}-hint`}>
      <legend className="field__label">Langues demandées</legend>
      <div className="skills-editor__add skills-editor__add--profile">
        <input
          className="input"
          aria-label="Nouvelle langue demandée"
          list={`${id}-list`}
          value={name}
          maxLength={100}
          placeholder="Français, Anglais…"
          disabled={full}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={onKeyDown}
          aria-invalid={error ? true : undefined}
        />
        <datalist id={`${id}-list`}>
          {COMMON_LANGUAGES.map((l) => (
            <option key={l} value={l} />
          ))}
        </datalist>
        <LevelSelect label="Niveau minimum de la nouvelle langue" value={minLevel} onChange={setMinLevel} />
        <Button type="button" variant="ghost" onClick={add} disabled={full || !name.trim()} aria-label="Ajouter la langue">
          Ajouter
        </Button>
      </div>
      {values.length > 0 && (
        <ul className="language-list language-list--job">
          {values.map((l, i) => (
            <li key={l.language} className="language-list__item">
              <span className="cell-strong">{l.language}</span>
              <LevelSelect
                label={`Niveau minimum en ${l.language}`}
                value={l.minLevel}
                onChange={(level) => onChange(values.map((v, j) => (j === i ? { ...v, minLevel: level } : v)))}
              />
              <Button type="button" variant="quiet" onClick={() => onChange(values.filter((_, j) => j !== i))} aria-label={`Retirer ${l.language}`}>
                Retirer
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error ? (
        <span className="field__error" id={`${id}-error`} role="alert">
          {error}
        </span>
      ) : (
        <span className="field__hint" id={`${id}-hint`}>
          {MAX_LANGUAGES} au maximum. Dès qu’une langue est demandée, elle compte pour 15 % du score.
        </span>
      )}
    </fieldset>
  );
}
