import { useId, useState, type KeyboardEvent } from 'react';
import { DEFAULT_SKILL_WEIGHT, SKILL_LEVEL_LABEL } from '../../lib/jobForm';
import type { JobSkill } from '../../types';
import { Button } from '../ui/Button';

const WEIGHTS = [1, 2, 3, 4, 5];
const LEVELS = Object.entries(SKILL_LEVEL_LABEL);

/**
 * FE-JOB-19 — compétences d'une offre : chacune obligatoire ou souhaitée, avec un poids (1 à 5)
 * et un niveau minimum facultatif. Les réglages choisis à l'ajout restent modifiables dans la liste.
 */
export function SkillsEditor({ values, onChange, error, max = 50 }: {
  values: JobSkill[];
  onChange: (values: JobSkill[]) => void;
  error?: string;
  max?: number;
}) {
  const id = useId();
  const [name, setName] = useState('');
  const [mandatory, setMandatory] = useState(true);
  const [weight, setWeight] = useState(DEFAULT_SKILL_WEIGHT);
  const [minLevel, setMinLevel] = useState<number | null>(null);

  const full = values.length >= max;

  function add() {
    const names = name
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const next = [...values];
    for (const n of names) {
      if (next.length >= max) break;
      if (!next.some((v) => v.name.toLowerCase() === n.toLowerCase())) next.push({ name: n, mandatory, weight, minLevel });
    }
    if (next.length !== values.length) onChange(next);
    setName('');
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (name.trim()) add();
    }
  }

  const update = (index: number, patch: Partial<JobSkill>) =>
    onChange(values.map((s, i) => (i === index ? { ...s, ...patch } : s)));

  return (
    <fieldset className="field skills-editor" aria-describedby={error ? `${id}-error` : `${id}-hint`}>
      <legend className="field__label">Compétences demandées</legend>
      <div className="skills-editor__add">
        <input
          id={`${id}-name`}
          className="input"
          aria-label="Nouvelle compétence"
          value={name}
          placeholder="Java, Spring Boot…"
          disabled={full}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={onKeyDown}
          aria-invalid={error ? true : undefined}
        />
        <label className="check">
          <input type="checkbox" checked={mandatory} onChange={(e) => setMandatory(e.target.checked)} />
          Obligatoire
        </label>
        <select className="select" aria-label="Poids de la nouvelle compétence" value={weight} onChange={(e) => setWeight(Number(e.target.value))}>
          {WEIGHTS.map((w) => (
            <option key={w} value={w}>
              Poids {w}
            </option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Niveau minimum de la nouvelle compétence"
          value={minLevel ?? ''}
          onChange={(e) => setMinLevel(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">Niveau libre</option>
          {LEVELS.map(([level, label]) => (
            <option key={level} value={level}>
              {label}
            </option>
          ))}
        </select>
        <Button type="button" variant="ghost" onClick={add} disabled={full || !name.trim()}>
          Ajouter
        </Button>
      </div>
      {values.length > 0 && (
        <div className="table-wrap">
          <table className="table skills-editor__table">
            <thead>
              <tr>
                <th scope="col">Compétence</th>
                <th scope="col">Obligatoire</th>
                <th scope="col">Poids</th>
                <th scope="col">Niveau minimum</th>
                <th scope="col">
                  <span className="visually-hidden">Retirer</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {values.map((s, i) => (
                <tr key={s.name}>
                  <td className="cell-strong">{s.name}</td>
                  <td>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={s.mandatory}
                        onChange={(e) => update(i, { mandatory: e.target.checked })}
                        aria-label={`${s.name} obligatoire`}
                      />
                      {s.mandatory ? 'Oui' : 'Souhaitée'}
                    </label>
                  </td>
                  <td>
                    <select className="select" aria-label={`Poids de ${s.name}`} value={s.weight} onChange={(e) => update(i, { weight: Number(e.target.value) })}>
                      {WEIGHTS.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select
                      className="select"
                      aria-label={`Niveau minimum de ${s.name}`}
                      value={s.minLevel ?? ''}
                      onChange={(e) => update(i, { minLevel: e.target.value ? Number(e.target.value) : null })}
                    >
                      <option value="">Libre</option>
                      {LEVELS.map(([level, label]) => (
                        <option key={level} value={level}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <Button type="button" variant="quiet" onClick={() => onChange(values.filter((_, j) => j !== i))} aria-label={`Retirer ${s.name}`}>
                      Retirer
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {error ? (
        <span className="field__error" id={`${id}-error`} role="alert">
          {error}
        </span>
      ) : (
        <span className="field__hint" id={`${id}-hint`}>
          Entrée ou virgule pour ajouter ({max} au maximum). Le poids (1 à 5) indique l’importance de la compétence ; au moins une doit être obligatoire.
        </span>
      )}
    </fieldset>
  );
}
