import { useState, type FormEvent } from 'react';
import type { TrackedInput, TrackedStatus } from '../../api/tracker';
import type { ContractType, WorkMode } from '../../types';
import { toUiError } from '../../lib/errors';
import { CONTRACT_LABEL, WORK_MODE_LABEL } from '../../lib/format';
import { isWebAddress, STATUS_OPTIONS } from '../../lib/tracker';
import { Button } from '../ui/Button';
import { SelectField, TextAreaField, TextField } from '../ui/Field';
import { Alert } from '../ui/States';
import { TagInput } from '../ui/TagInput';

const options = <T extends string>(labels: Record<T, string>) => (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

/** FE-TRACK-01 : les champs d'une offre suivie, remplis par l'IA ou à la main. `withStatus` : à la création seulement. */
export function TrackedOfferForm({ initial, withStatus, submitLabel, onSubmit, onCancel }: {
  initial: TrackedInput;
  withStatus?: boolean;
  submitLabel: string;
  onSubmit: (input: TrackedInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [input, setInput] = useState(initial);
  const [problems, setProblems] = useState<{ title?: string; url?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const status = input.status ?? 'TO_APPLY';

  function set<K extends keyof TrackedInput>(key: K, value: TrackedInput[K]) {
    setInput((prev) => ({ ...prev, [key]: value }));
    if (key in problems) setProblems((prev) => ({ ...prev, [key]: undefined }));
  }

  const text = (key: 'title' | 'company' | 'location' | 'salary' | 'source' | 'url' | 'description' | 'deadline' | 'appliedOn') => ({
    value: input[key] ?? '',
    onChange: (e: { target: { value: string } }) => set(key, key === 'title' ? e.target.value : e.target.value || null),
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const url = input.url?.trim() || null;
    const found = {
      title: input.title.trim() ? undefined : 'Indiquez l’intitulé du poste.',
      url: url && !isWebAddress(url) ? 'Le lien doit commencer par https:// ou http://.' : undefined,
    };
    setProblems(found);
    if (found.title || found.url) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit({ ...input, url, status: withStatus ? status : undefined });
    } catch (err) {
      setError(toUiError(err).message);
      setSaving(false);
    }
  }

  return (
    <form className="panel form tracked-form" onSubmit={(e) => void submit(e)} noValidate>
      <div className="form-row">
        <TextField label="Intitulé du poste" maxLength={200} error={problems.title} {...text('title')} />
        <TextField label="Entreprise" maxLength={200} {...text('company')} />
      </div>
      <div className="form-row">
        <TextField label="Lieu" maxLength={200} {...text('location')} />
        <SelectField label="Contrat" placeholder="Non précisé" options={options(CONTRACT_LABEL)} value={input.contractType ?? ''}
          onChange={(e) => set('contractType', (e.target.value || null) as ContractType | null)} />
        <SelectField label="Mode de travail" placeholder="Non précisé" options={options(WORK_MODE_LABEL)} value={input.workMode ?? ''}
          onChange={(e) => set('workMode', (e.target.value || null) as WorkMode | null)} />
      </div>
      <div className="form-row">
        <TextField label="Salaire" maxLength={120} {...text('salary')} />
        <TextField label="Date limite pour postuler" type="date" {...text('deadline')} />
      </div>
      <div className="form-row">
        <TextField label="Lien de l’offre" type="url" inputMode="url" maxLength={2000} error={problems.url} {...text('url')} />
        <TextField label="Trouvée sur" maxLength={80} hint="LinkedIn, Indeed, Keejob…" {...text('source')} />
      </div>
      {withStatus && (
        <div className="form-row">
          <SelectField label="Où en êtes-vous ?" options={STATUS_OPTIONS} value={status} onChange={(e) => set('status', e.target.value as TrackedStatus)} />
        </div>
      )}
      {(!withStatus || status !== 'TO_APPLY') && (
        <div className="form-row">
          <TextField label="Date de candidature" type="date" {...text('appliedOn')} />
        </div>
      )}
      <TagInput label="Compétences demandées" values={input.skills} onChange={(skills) => set('skills', skills)} max={50}
        hint="Entrée pour ajouter. La simulation d’entretien s’appuie dessus." />
      <TextAreaField label="Texte de l’offre" rows={8} maxLength={20000} hint="Gardez-le : l’offre peut disparaître du site." {...text('description')} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={saving}>
          {submitLabel}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
