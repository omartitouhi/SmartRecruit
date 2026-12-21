import { useEffect, useId, useRef, useState } from 'react';
import { APPLICATION_STATUS } from '../../lib/format';
import { defaultStage, MAX_STEPS, newStep, RECRUITMENT_STAGES, STEP_DURATION_MAX, STEP_NAME_MAX, type StepDraft } from '../../lib/recruitment';
import { Button } from '../ui/Button';
import { SelectField, TextField } from '../ui/Field';

const Arrow = ({ down = false }: { down?: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
    <path d={down ? 'M2.5 5 7 9.5 11.5 5' : 'M2.5 9 7 4.5 11.5 9'} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

/**
 * FE-JOB-22 — étapes du recrutement (6 au plus). L'ordre se change au clavier avec les boutons Monter et
 * Descendre, ou à la souris en glissant la poignée ; le déplacement est annoncé aux lecteurs d'écran.
 */
export function StepsEditor({ values, onChange, errors }: {
  values: StepDraft[];
  onChange: (values: StepDraft[]) => void;
  /** Toutes les erreurs du formulaire : `recruitmentSteps` et `recruitmentSteps[0].name`… */
  errors: Record<string, string>;
}) {
  const id = useId();
  const listRef = useRef<HTMLOListElement>(null);
  const focusAfterMove = useRef<string | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState('');

  // Moving a row in the DOM drops the focus: give it back to the button that was used.
  useEffect(() => {
    if (!focusAfterMove.current) return;
    listRef.current?.querySelector<HTMLElement>(focusAfterMove.current)?.focus();
    focusAfterMove.current = null;
  }, [values]);

  const update = (key: number, patch: Partial<StepDraft>) => onChange(values.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  const label = (step: StepDraft, index: number) => step.name.trim() || `Étape ${index + 1}`;

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= values.length) return;
    const next = [...values];
    const [step] = next.splice(from, 1);
    next.splice(to, 0, step);
    onChange(next);
    setAnnouncement(`${label(step, from)} : position ${to + 1} sur ${next.length}.`);
  }

  function moveByButton(index: number, delta: -1 | 1) {
    const to = index + delta;
    // At either end the button used is disabled: the other one takes the focus.
    const direction = to === 0 ? 'down' : to === values.length - 1 ? 'up' : delta < 0 ? 'up' : 'down';
    focusAfterMove.current = `[data-step="${values[index].key}"] [data-move="${direction}"]`;
    move(index, to);
  }

  function add() {
    const step = newStep();
    focusAfterMove.current = `[data-step="${step.key}"] input`;
    onChange([...values, step]);
  }

  return (
    <fieldset className="field steps-editor" aria-describedby={`${id}-hint`}>
      <legend className="visually-hidden">Étapes du recrutement</legend>
      <span className="field__hint" id={`${id}-hint`}>
        {MAX_STEPS} au maximum, dans l’ordre. Le statut associé indique au candidat où en est sa candidature.
      </span>
      {values.length > 0 && (
        <ol className="steps-editor__list" ref={listRef}>
          {values.map((step, i) => (
            <li
              key={step.key}
              data-step={step.key}
              className="steps-editor__item"
              data-dragged={dragged === i || undefined}
              onDragOver={(e) => {
                if (dragged === null) return;
                e.preventDefault();
                if (dragged !== i) {
                  move(dragged, i);
                  setDragged(i);
                }
              }}
              onDrop={(e) => e.preventDefault()}
            >
              <span
                className="steps-editor__handle"
                draggable
                title="Glisser pour déplacer"
                aria-hidden="true"
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(step.key));
                  setDragged(i);
                }}
                onDragEnd={() => setDragged(null)}
              >
                {i + 1}
              </span>
              <TextField
                label={`Nom de l’étape ${i + 1}`}
                value={step.name}
                maxLength={STEP_NAME_MAX}
                placeholder="Entretien technique"
                onChange={(e) => update(step.key, { name: e.target.value })}
                error={errors[`recruitmentSteps[${i}].name`]}
              />
              <TextField
                label="Durée ou délai"
                aria-label={`Durée ou délai de l’étape ${i + 1}`}
                value={step.duration}
                maxLength={STEP_DURATION_MAX}
                placeholder="45 min"
                onChange={(e) => update(step.key, { duration: e.target.value })}
                error={errors[`recruitmentSteps[${i}].duration`]}
              />
              <SelectField
                label="Statut associé"
                aria-label={`Statut associé à l’étape ${i + 1}`}
                value={step.stage}
                placeholder={`Auto : ${APPLICATION_STATUS[defaultStage(i, values.length)].label}`}
                onChange={(e) => update(step.key, { stage: e.target.value as StepDraft['stage'] })}
                options={RECRUITMENT_STAGES.map((value) => ({ value, label: APPLICATION_STATUS[value].label }))}
                error={errors[`recruitmentSteps[${i}].stage`]}
              />
              <span className="steps-editor__actions">
                <Button variant="quiet" data-move="up" disabled={i === 0} aria-label={`Monter ${label(step, i)}`} title="Monter" onClick={() => moveByButton(i, -1)}>
                  <Arrow />
                </Button>
                <Button variant="quiet" data-move="down" disabled={i === values.length - 1} aria-label={`Descendre ${label(step, i)}`} title="Descendre" onClick={() => moveByButton(i, 1)}>
                  <Arrow down />
                </Button>
                <Button variant="quiet" aria-label={`Retirer ${label(step, i)}`} onClick={() => onChange(values.filter((s) => s.key !== step.key))}>
                  Retirer
                </Button>
              </span>
            </li>
          ))}
        </ol>
      )}
      <span>
        <Button variant="ghost" onClick={add} disabled={values.length >= MAX_STEPS}>
          Ajouter une étape
        </Button>
      </span>
      {errors.recruitmentSteps && (
        <span className="field__error" role="alert">
          {errors.recruitmentSteps}
        </span>
      )}
      <span className="visually-hidden" aria-live="polite">
        {announcement}
      </span>
    </fieldset>
  );
}
