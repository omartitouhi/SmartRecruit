import { useState } from 'react';
import { candidatesApi, fullName } from '../../../api/candidates';
import { CandidateAvatar } from '../../../components/domain/CandidateAvatar';
import { CandidateFacts } from '../../../components/domain/CandidateSummary';
import { Button } from '../../../components/ui/Button';
import { Alert } from '../../../components/ui/States';
import { useToast } from '../../../components/ui/toast';
import { toUiError } from '../../../lib/errors';
import { DEFAULT_VISIBILITY, recruiterView } from '../../../lib/profile';
import type { CandidateProfile, CandidateProfileVisibility } from '../../../types';

const FIELDS: { key: keyof CandidateProfileVisibility; label: string }[] = [
  { key: 'phone', label: 'Montrer mon téléphone' },
  { key: 'location', label: 'Montrer ma ville' },
  { key: 'expectedSalary', label: 'Montrer mon salaire attendu' },
];

/** FE-COMP-03 — présence dans la CVthèque ; FE-USER-15 — champs montrés aux recruteurs, avec un aperçu qui suit chaque changement avant l'enregistrement. */
export function VisibilityPanel({ profile, onSaved }: { profile: CandidateProfile; onSaved: (p: CandidateProfile) => void }) {
  const notify = useToast();
  const saved = profile.visibility ?? DEFAULT_VISIBILITY;
  const [draft, setDraft] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = draft.searchable !== saved.searchable || FIELDS.some(({ key }) => draft[key] !== saved[key]);
  const view = recruiterView(profile, draft);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      onSaved(await candidatesApi.saveVisibility(draft));
      notify('Visibilité enregistrée.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel form" id="visibilite" aria-labelledby="visibility-title">
      <h2 className="panel__title" id="visibility-title">
        Ce que voient les recruteurs
      </h2>
      <fieldset className="fieldset">
        <legend className="field__label">CVthèque</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.searchable}
            aria-describedby="searchable-hint"
            onChange={(e) => setDraft((d) => ({ ...d, searchable: e.target.checked }))}
          />
          Profil visible par les recruteurs
        </label>
        <span className="field__hint" id="searchable-hint">
          Si vous cochez cette case, tous les recruteurs inscrits peuvent vous trouver par compétences, niveau ou ville, et lire votre
          profil, votre email et votre CV sans que vous ayez postulé. Sinon, vous n’apparaissez pas dans leurs recherches. Vous pouvez
          changer d’avis à tout moment.
        </span>
      </fieldset>
      <div className="visibility">
        <fieldset className="fieldset">
          <legend className="field__label">Champs visibles</legend>
          <div className="stack">
            {FIELDS.map(({ key, label }) => (
              <label className="check" key={key}>
                <input type="checkbox" checked={draft[key]} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.checked }))} />
                {label}
              </label>
            ))}
          </div>
          <span className="field__hint">
            Votre email reste visible pour que l’on puisse vous contacter. Votre CV est montré en entier : retirez-en ce que vous
            voulez garder pour vous.
          </span>
        </fieldset>
        <div className="visibility__preview" role="region" aria-label="Aperçu vu par un recruteur" aria-live="polite">
          <p className="field__label">Vu par un recruteur</p>
          <div className="member">
            <CandidateAvatar candidate={view} size="lg" />
            <span className="member__who">
              <span className="cell-strong">{fullName(view)}</span>
              {view.headline && <span className="muted">{view.headline}</span>}
            </span>
          </div>
          <CandidateFacts candidate={view} />
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button loading={saving} disabled={!changed} onClick={save}>
          Enregistrer la visibilité
        </Button>
      </div>
    </section>
  );
}
