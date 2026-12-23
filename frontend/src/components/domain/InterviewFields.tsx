import { INTERVIEW_MODE_LABEL, INTERVIEW_TYPE_LABEL } from '../../lib/format';
import {
  INTERVIEW_LOCATION_MAX,
  INTERVIEW_MAX_MINUTES,
  INTERVIEW_MAX_SLOTS,
  INTERVIEW_MIN_MINUTES,
  nextSlot,
  type InterviewDraft,
} from '../../lib/interview';
import type { InterviewMode, InterviewType } from '../../types';
import { Button } from '../ui/Button';
import { SelectField, TextField } from '../ui/Field';

const LOCATION_HINT: Record<Exclude<InterviewMode, 'VIDEO'>, string> = {
  ON_SITE: 'Adresse et étage, par exemple.',
  PHONE: 'Facultatif : qui appelle qui.',
};

/**
 * Créneaux proposés au candidat (BE-INT-01) : 1 à 5 dates et heures, puis durée, format et lieu communs. Les règles
 * sont dans `lib/interview` (`draftErrors`) ; les erreurs de créneau arrivent sous `slots` et `slots.i`.
 */
export function InterviewFields({ value, onChange, errors = {} }: {
  value: InterviewDraft;
  onChange: (next: InterviewDraft) => void;
  errors?: Record<string, string>;
}) {
  const setSlot = (index: number, at: string) => onChange({ ...value, slots: value.slots.map((s, i) => (i === index ? at : s)) });
  const removeSlot = (index: number) => onChange({ ...value, slots: value.slots.filter((_, i) => i !== index) });
  return (
    <fieldset className="fieldset interview-fields">
      <legend className="field__label">Créneaux proposés</legend>
      <ol className="slot-inputs">
        {value.slots.map((at, i) => (
          <li key={i} className="slot-inputs__row">
            <TextField
              label={`Créneau ${i + 1}`}
              type="datetime-local"
              value={at}
              onChange={(e) => setSlot(i, e.target.value)}
              error={errors[`slots.${i}`]}
              required
            />
            {value.slots.length > 1 && (
              <Button variant="quiet" onClick={() => removeSlot(i)} aria-label={`Retirer le créneau ${i + 1}`}>
                Retirer
              </Button>
            )}
          </li>
        ))}
      </ol>
      {errors.slots && (
        <span className="field__error" role="alert">
          {errors.slots}
        </span>
      )}
      {value.slots.length < INTERVIEW_MAX_SLOTS && (
        <span>
          <Button variant="quiet" onClick={() => onChange({ ...value, slots: [...value.slots, nextSlot(value)] })}>
            Ajouter un créneau
          </Button>
        </span>
      )}
      <SelectField
        label="Type d’entretien"
        value={value.type}
        onChange={(e) => onChange({ ...value, type: e.target.value as InterviewType })}
        options={Object.entries(INTERVIEW_TYPE_LABEL).map(([v, label]) => ({ value: v, label }))}
      />
      <div className="form-row">
        <TextField
          label="Durée (minutes)"
          type="number"
          inputMode="numeric"
          min={INTERVIEW_MIN_MINUTES}
          max={INTERVIEW_MAX_MINUTES}
          step={15}
          value={value.duration}
          onChange={(e) => onChange({ ...value, duration: e.target.value })}
          error={errors.durationMinutes}
        />
        <SelectField
          label="Format"
          value={value.mode}
          onChange={(e) => onChange({ ...value, mode: e.target.value as InterviewMode })}
          options={Object.entries(INTERVIEW_MODE_LABEL).map(([v, label]) => ({ value: v, label }))}
          error={errors.mode}
        />
      </div>
      {value.mode === 'VIDEO' ? (
        <p className="field__hint">
          L’appel vidéo a lieu dans SmartRecruit : la salle ouvre 15 minutes avant l’heure, pour vous et pour le candidat.
        </p>
      ) : (
        <TextField
          label={value.mode === 'ON_SITE' ? 'Adresse' : 'Précisions'}
          value={value.location}
          maxLength={INTERVIEW_LOCATION_MAX}
          onChange={(e) => onChange({ ...value, location: e.target.value })}
          hint={LOCATION_HINT[value.mode]}
          error={errors.location}
        />
      )}
    </fieldset>
  );
}
