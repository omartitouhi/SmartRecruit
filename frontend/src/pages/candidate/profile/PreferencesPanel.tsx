import { useState, type FormEvent } from 'react';
import { candidatesApi } from '../../../api/candidates';
import { Button } from '../../../components/ui/Button';
import { TextField } from '../../../components/ui/Field';
import { Alert } from '../../../components/ui/States';
import { TagInput } from '../../../components/ui/TagInput';
import { useToast } from '../../../components/ui/toast';
import { toUiError } from '../../../lib/errors';
import { AVAILABILITY, CONTRACT_LABEL, WORK_MODE_LABEL } from '../../../lib/format';
import { EMPTY_PREFERENCES } from '../../../lib/preferences';
import type { Availability, CandidatePreferences, CandidateProfile, ContractType, WorkMode } from '../../../types';

const AVAILABILITIES = Object.keys(AVAILABILITY) as Availability[];
const CONTRACTS = Object.keys(CONTRACT_LABEL) as ContractType[];
const WORK_MODES = Object.keys(WORK_MODE_LABEL) as WorkMode[];

/** Champs numériques saisis comme texte : « » → null, sinon un entier. */
interface Draft extends Omit<CandidatePreferences, 'expectedSalary' | 'noticePeriodWeeks'> {
  expectedSalary: string;
  noticePeriodWeeks: string;
}

const toDraft = (p: CandidatePreferences): Draft => ({
  ...p,
  expectedSalary: p.expectedSalary === null ? '' : String(p.expectedSalary),
  noticePeriodWeeks: p.noticePeriodWeeks === null ? '' : String(p.noticePeriodWeeks),
});

const toNumber = (value: string) => (value.trim() === '' ? null : Number(value));

/** Erreurs de saisie, avec les mêmes clés que les fieldErrors de user-service. */
function validatePreferences(draft: Draft) {
  const e: Record<string, string> = {};
  const salary = toNumber(draft.expectedSalary);
  if (salary !== null && (!Number.isInteger(salary) || salary < 0 || salary > 1_000_000)) {
    e.expectedSalary = 'Un montant entier entre 0 et 1 000 000.';
  }
  const notice = toNumber(draft.noticePeriodWeeks);
  if (notice !== null && (!Number.isInteger(notice) || notice < 0 || notice > 52)) {
    e.noticePeriodWeeks = 'Un nombre de semaines entre 0 et 52.';
  }
  return e;
}

const toggle = <T,>(list: T[], value: T, on: boolean) => (on ? [...list, value] : list.filter((v) => v !== value));

/** FE-USER-12 : « Ce que je recherche » et la disponibilité, enregistrés à part du reste du profil (BE-USER-13). */
export function PreferencesPanel({ profile, onSaved }: { profile: CandidateProfile; onSaved: (p: CandidateProfile) => void }) {
  const notify = useToast();
  const [draft, setDraft] = useState<Draft>(() => toDraft(profile.preferences ?? EMPTY_PREFERENCES));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const found = validatePreferences(draft);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      const saved = await candidatesApi.savePreferences({
        ...draft,
        expectedSalary: toNumber(draft.expectedSalary),
        noticePeriodWeeks: toNumber(draft.noticePeriodWeeks),
        availableFrom: draft.availableFrom || null,
      });
      onSaved(saved);
      notify('Préférences enregistrées.');
    } catch (err) {
      const ui = toUiError(err);
      setErrors(ui.fieldErrors);
      setFormError(ui.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="panel form" id="recherche" aria-labelledby="prefs-title" onSubmit={onSubmit} noValidate>
      <div className="panel__head" style={{ marginBottom: 0 }}>
        <h2 className="panel__title" id="prefs-title">
          Ce que je recherche
        </h2>
        <span className="muted">Visible par les recruteurs</span>
      </div>

      <fieldset className="fieldset">
        <legend className="field__label">Disponibilité</legend>
        <div className="choice-group">
          {AVAILABILITIES.map((value) => (
            <label className="choice" key={value}>
              <input
                type="radio"
                name="availability"
                value={value}
                checked={draft.availability === value}
                onChange={() => set('availability', value)}
              />
              <span className="choice__title">{AVAILABILITY[value].label}</span>
              <span className="choice__text">{AVAILABILITY[value].hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="form-row">
        <TextField
          label="Disponible à partir du"
          type="date"
          value={draft.availableFrom ?? ''}
          onChange={(e) => set('availableFrom', e.target.value || null)}
          error={errors.availableFrom}
        />
        <TextField
          label="Préavis (semaines)"
          type="number"
          inputMode="numeric"
          min={0}
          max={52}
          value={draft.noticePeriodWeeks}
          onChange={(e) => set('noticePeriodWeeks', e.target.value)}
          error={errors.noticePeriodWeeks}
        />
        <TextField
          label="Salaire mensuel brut attendu (TND)"
          type="number"
          inputMode="numeric"
          min={0}
          step={100}
          placeholder="3000"
          value={draft.expectedSalary}
          onChange={(e) => set('expectedSalary', e.target.value)}
          error={errors.expectedSalary}
        />
      </div>

      <div className="form-row">
        <TagInput
          label="Postes recherchés"
          values={draft.targetTitles}
          onChange={(v) => set('targetTitles', v)}
          placeholder="Développeuse backend, Tech lead…"
          max={10}
          error={errors.targetTitles}
        />
        <TagInput
          label="Lieux de travail souhaités"
          values={draft.locations}
          onChange={(v) => set('locations', v)}
          placeholder="Tunis, Sousse…"
          max={10}
          error={errors.locations}
        />
      </div>
      <label className="check">
        <input type="checkbox" checked={draft.willingToRelocate} onChange={(e) => set('willingToRelocate', e.target.checked)} />
        Prêt·e à déménager pour un poste
      </label>

      <div className="form-row">
        <fieldset className="fieldset">
          <legend className="field__label">Contrats</legend>
          <div className="check-row">
            {CONTRACTS.map((value) => (
              <label className="check" key={value}>
                <input
                  type="checkbox"
                  checked={draft.contractTypes.includes(value)}
                  onChange={(e) => set('contractTypes', toggle(draft.contractTypes, value, e.target.checked))}
                />
                {CONTRACT_LABEL[value]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="fieldset">
          <legend className="field__label">Modes de travail</legend>
          <div className="check-row">
            {WORK_MODES.map((value) => (
              <label className="check" key={value}>
                <input
                  type="checkbox"
                  checked={draft.remote.includes(value)}
                  onChange={(e) => set('remote', toggle(draft.remote, value, e.target.checked))}
                />
                {WORK_MODE_LABEL[value]}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      {formError && <Alert tone="error">{formError}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={saving}>
          Enregistrer mes préférences
        </Button>
      </div>
    </form>
  );
}
