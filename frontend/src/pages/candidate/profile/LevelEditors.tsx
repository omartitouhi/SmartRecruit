import { useId, useState, type KeyboardEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { LANGUAGE_LEVEL_TEXT, LANGUAGE_LEVELS, SKILL_LEVEL_TEXT, SKILL_LEVELS } from '../../../lib/skills';
import type { CandidateLanguage, CandidateSkill, LanguageLevel, SkillLevel } from '../../../types';

const splitNames = (text: string) =>
  text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Petite jauge à quatre crans : débutant → expert ; vide tant que le niveau est « à confirmer ». */
export function LevelGauge({ level }: { level: SkillLevel | null }) {
  const filled = level ? SKILL_LEVELS.indexOf(level) + 1 : 0;
  return (
    <span
      className={`level-gauge${level ? '' : ' level-gauge--unset'}`}
      role="meter"
      aria-label={level ? `Niveau ${SKILL_LEVEL_TEXT[level].toLowerCase()}` : 'Niveau à confirmer'}
      aria-valuemin={0}
      aria-valuemax={SKILL_LEVELS.length}
      aria-valuenow={filled}
    >
      {SKILL_LEVELS.map((l, i) => (
        <span key={l} className={`level-gauge__step${i < filled ? ' is-on' : ''}`} />
      ))}
    </span>
  );
}

/**
 * FE-USER-09 — compétences du profil : niveau (débutant → expert) et années de pratique par compétence.
 * Une compétence sans niveau est « à confirmer » : elle compte comme possédée mais son niveau n'est pas
 * comparé au minimum demandé par l'offre (AI-MATCH-05).
 */
export function SkillLevelsEditor({ values, onChange, error, max = 100 }: {
  values: CandidateSkill[];
  onChange: (values: CandidateSkill[]) => void;
  error?: string;
  max?: number;
}) {
  const id = useId();
  const [name, setName] = useState('');
  const [level, setLevel] = useState<SkillLevel | null>(null);
  const full = values.length >= max;

  function add() {
    const next = [...values];
    for (const n of splitNames(name)) {
      if (next.length >= max) break;
      if (!next.some((v) => sameName(v.name, n))) next.push({ name: n, level, years: null });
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

  const update = (index: number, patch: Partial<CandidateSkill>) =>
    onChange(values.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  const unset = values.filter((s) => !s.level).length;

  return (
    <fieldset className="field skills-editor" aria-describedby={error ? `${id}-error` : `${id}-hint`}>
      <legend className="field__label">Compétences</legend>
      <div className="skills-editor__add skills-editor__add--profile">
        <input
          className="input"
          aria-label="Nouvelle compétence"
          value={name}
          placeholder="Java, Spring Boot, SQL…"
          disabled={full}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={onKeyDown}
          aria-invalid={error ? true : undefined}
        />
        <select
          className="select"
          aria-label="Niveau de la nouvelle compétence"
          value={level ?? ''}
          onChange={(e) => setLevel((e.target.value as SkillLevel) || null)}
        >
          <option value="">Niveau à confirmer</option>
          {SKILL_LEVELS.map((l) => (
            <option key={l} value={l}>
              {SKILL_LEVEL_TEXT[l]}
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
                <th scope="col">Niveau</th>
                <th scope="col">Années</th>
                <th scope="col">
                  <span className="visually-hidden">Jauge</span>
                </th>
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
                    <select
                      className="select"
                      aria-label={`Niveau de ${s.name}`}
                      value={s.level ?? ''}
                      onChange={(e) => update(i, { level: (e.target.value as SkillLevel) || null })}
                    >
                      <option value="">À confirmer</option>
                      {SKILL_LEVELS.map((l) => (
                        <option key={l} value={l}>
                          {SKILL_LEVEL_TEXT[l]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      className="input skills-editor__years"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={50}
                      aria-label={`Années de pratique de ${s.name}`}
                      value={s.years ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        update(i, { years: raw === '' ? null : Math.max(0, Math.min(50, Math.round(Number(raw)))) });
                      }}
                    />
                  </td>
                  <td>
                    <LevelGauge level={s.level} />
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
          Entrée ou virgule pour ajouter. C’est le critère qui pèse le plus dans le score : votre niveau est comparé au niveau minimum de l’offre.
          {unset > 0 && ` ${unset} niveau${unset > 1 ? 'x' : ''} à confirmer.`}
        </span>
      )}
    </fieldset>
  );
}

/** FE-USER-10 — langues du profil avec leur niveau CECRL (A1 à C2) ou « Langue maternelle ». */
export function LanguagesEditor({ values, onChange, error, max = 30 }: {
  values: CandidateLanguage[];
  onChange: (values: CandidateLanguage[]) => void;
  error?: string;
  max?: number;
}) {
  const id = useId();
  const [name, setName] = useState('');
  const [level, setLevel] = useState<LanguageLevel | null>(null);
  const full = values.length >= max;

  function add() {
    const next = [...values];
    for (const n of splitNames(name)) {
      if (next.length >= max) break;
      if (!next.some((v) => sameName(v.language, n))) next.push({ language: n, level });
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

  const update = (index: number, patch: Partial<CandidateLanguage>) =>
    onChange(values.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  const levelSelect = (value: LanguageLevel | null, onSelect: (level: LanguageLevel | null) => void, label: string, empty: string) => (
    <select className="select" aria-label={label} value={value ?? ''} onChange={(e) => onSelect((e.target.value as LanguageLevel) || null)}>
      <option value="">{empty}</option>
      {LANGUAGE_LEVELS.map((l) => (
        <option key={l} value={l}>
          {LANGUAGE_LEVEL_TEXT[l]}
        </option>
      ))}
    </select>
  );

  return (
    <fieldset className="field skills-editor" aria-describedby={error ? `${id}-error` : `${id}-hint`}>
      <legend className="field__label">Langues</legend>
      <div className="skills-editor__add skills-editor__add--profile">
        <input
          className="input"
          aria-label="Nouvelle langue"
          value={name}
          placeholder="Français, Anglais…"
          disabled={full}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={onKeyDown}
          aria-invalid={error ? true : undefined}
        />
        {levelSelect(level, setLevel, 'Niveau de la nouvelle langue', 'Niveau à préciser')}
        <Button type="button" variant="ghost" onClick={add} disabled={full || !name.trim()}>
          Ajouter
        </Button>
      </div>
      {values.length > 0 && (
        <ul className="language-list">
          {values.map((l, i) => (
            <li key={l.language} className="language-list__item">
              <span className="cell-strong">{l.language}</span>
              {levelSelect(l.level, (level) => update(i, { level }), `Niveau de ${l.language}`, 'À préciser')}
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
          Niveaux du cadre européen (A1 à C2) ou langue maternelle, comparés aux langues demandées par les offres.
        </span>
      )}
    </fieldset>
  );
}
