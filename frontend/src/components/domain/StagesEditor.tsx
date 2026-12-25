import { useEffect, useRef, useState } from 'react';
import { CRITERION_MAX, inOrder, MAX_CRITERIA, MAX_INTERVIEWERS, MAX_STAGES, newStage, STAGE_NAME_MAX, type StageDraft } from '../../lib/pipeline';
import type { StagePhase } from '../../types';
import { Button } from '../ui/Button';
import { TextField } from '../ui/Field';
import { TagInput } from '../ui/TagInput';

export interface Member {
  id: string;
  name: string;
}

const SECTIONS: { phase: StagePhase; title: string; hint: string; placeholder: string }[] = [
  { phase: 'IN_REVIEW', title: 'Examen des candidatures', hint: 'Le candidat voit « En revue », quelle que soit l’étape.', placeholder: 'Préqualification' },
  { phase: 'INTERVIEW', title: 'Entretiens', hint: 'Le candidat voit « Entretien ». Chaque étape est un tour, avec sa propre grille d’évaluation.', placeholder: 'Entretien technique' },
];

/**
 * BE-PIPE-01 — étapes d'un pipeline, en deux groupes : examen puis entretiens. L'ordre se change au sein d'un groupe
 * avec les boutons Monter et Descendre ; le déplacement est annoncé aux lecteurs d'écran.
 */
export function StagesEditor({ values, onChange, errors, members }: {
  values: StageDraft[];
  onChange: (values: StageDraft[]) => void;
  /** Par `key` d'étape. */
  errors: Record<number, string>;
  members: Member[];
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  // Moving a row in the DOM drops the focus: give it back to the button that was used, or to the new stage.
  useEffect(() => {
    if (!focusNext.current) return;
    rootRef.current?.querySelector<HTMLElement>(focusNext.current)?.focus();
    focusNext.current = null;
  }, [values]);

  const update = (key: number, patch: Partial<StageDraft>) => onChange(values.map((s) => (s.key === key ? { ...s, ...patch } : s)));

  function move(group: StageDraft[], from: number, delta: -1 | 1) {
    const to = from + delta;
    const next = [...group];
    const [stage] = next.splice(from, 1);
    next.splice(to, 0, stage);
    // At either end the button used is disabled: the other one takes the focus.
    const direction = to === 0 ? 'down' : to === next.length - 1 ? 'up' : delta < 0 ? 'up' : 'down';
    focusNext.current = `[data-stage="${stage.key}"] [data-move="${direction}"]`;
    onChange(inOrder([...values.filter((s) => s.phase !== stage.phase), ...next]));
    setAnnouncement(`${stage.name.trim() || 'Étape sans nom'} : position ${to + 1} sur ${next.length}.`);
  }

  function add(phase: StagePhase) {
    const stage = newStage(phase);
    focusNext.current = `[data-stage="${stage.key}"] input`;
    onChange(inOrder([...values, stage]));
  }

  return (
    <div className="stages" ref={rootRef}>
      {SECTIONS.map(({ phase, title, hint, placeholder }) => {
        const group = values.filter((s) => s.phase === phase);
        return (
          <section key={phase} className="panel stages__group" aria-label={title}>
            <div>
              <h2 className="panel__title">{title}</h2>
              <p className="panel__sub">{hint}</p>
            </div>
            <ol className="stages__list">
              {group.map((stage, i) => {
                const label = stage.name.trim() || `Étape ${i + 1}`;
                return (
                  <li key={stage.key} data-stage={stage.key} className="stages__item">
                    <div className="stages__head">
                      <span className="stages__number" aria-hidden="true">
                        {i + 1}
                      </span>
                      <TextField
                        label={`Nom de l’étape ${i + 1}`}
                        value={stage.name}
                        maxLength={STAGE_NAME_MAX}
                        placeholder={placeholder}
                        onChange={(e) => update(stage.key, { name: e.target.value })}
                        error={errors[stage.key]}
                      />
                    </div>
                    {phase === 'INTERVIEW' && (
                      <TagInput
                        label="Critères d’évaluation"
                        values={stage.criteria}
                        max={MAX_CRITERIA}
                        placeholder="Architecture"
                        hint={
                          stage.criteria.length
                            ? 'Chaque critère se note de 1 à 5. 8 au maximum.'
                            : 'Sans critère : compétences techniques, communication, motivation et adéquation culturelle.'
                        }
                        onChange={(criteria) => update(stage.key, { criteria: criteria.map((c) => c.slice(0, CRITERION_MAX)) })}
                      />
                    )}
                    {members.length > 0 && (
                      <fieldset className="fieldset stages__people">
                        <legend className="field__label">Personnes prévenues</legend>
                        {members.map((m) => {
                          const on = stage.interviewers.includes(m.id);
                          return (
                            <label key={m.id} className="check">
                              <input
                                type="checkbox"
                                checked={on}
                                disabled={!on && stage.interviewers.length >= MAX_INTERVIEWERS}
                                onChange={() => update(stage.key, { interviewers: on ? stage.interviewers.filter((id) => id !== m.id) : [...stage.interviewers, m.id] })}
                              />
                              {m.name}
                            </label>
                          );
                        })}
                      </fieldset>
                    )}
                    <span className="detail-actions">
                      <Button variant="quiet" data-move="up" disabled={i === 0} aria-label={`Monter ${label}`} onClick={() => move(group, i, -1)}>
                        Monter
                      </Button>
                      <Button variant="quiet" data-move="down" disabled={i === group.length - 1} aria-label={`Descendre ${label}`} onClick={() => move(group, i, 1)}>
                        Descendre
                      </Button>
                      <Button
                        variant="quiet"
                        disabled={group.length === 1}
                        aria-label={`Retirer ${label}`}
                        onClick={() => onChange(values.filter((s) => s.key !== stage.key))}
                      >
                        Retirer
                      </Button>
                    </span>
                  </li>
                );
              })}
            </ol>
            <span>
              <Button variant="ghost" disabled={values.length >= MAX_STAGES} onClick={() => add(phase)}>
                {phase === 'INTERVIEW' ? 'Ajouter un entretien' : 'Ajouter une étape d’examen'}
              </Button>
            </span>
          </section>
        );
      })}
      <span className="visually-hidden" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}
