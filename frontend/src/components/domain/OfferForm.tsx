import { useState } from 'react';
import { CONTRACT_LABEL } from '../../lib/format';
import { toUiError } from '../../lib/errors';
import { DEFAULT_LETTER, FIELDS_HINT, fillLetter, LETTER_MAX, termsErrors, toTerms, type TermsDraft, type TermsErrors } from '../../lib/offers';
import type { ContractType, OfferTemplate } from '../../types';
import type { OfferLetterRequest } from '../../api/offers';
import { Button } from '../ui/Button';
import { SelectField, TextAreaField, TextField } from '../ui/Field';
import { Alert } from '../ui/States';
import { LetterText } from './OfferLetterView';

/** FE-OFFER-01 — conditions, lettre à partir d'un modèle, et aperçu de ce que le candidat recevra. */
export function OfferForm({ initial, templates, names, owner, onSave, onCancel }: {
  initial: { terms: TermsDraft; content: string | null };
  templates: OfferTemplate[];
  names: { candidate: string; company: string };
  /** Un membre fait valider la proposition par un propriétaire. */
  owner: boolean;
  onSave: (request: OfferLetterRequest, send: boolean) => Promise<void>;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState(initial.terms);
  const [content, setContent] = useState(initial.content ?? templates[0]?.content ?? DEFAULT_LETTER);
  const [template, setTemplate] = useState('');
  const [errors, setErrors] = useState<TermsErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'send' | null>(null);
  const preview = fillLetter(content, draft, names);

  const field = (name: keyof TermsDraft) => ({
    value: draft[name],
    error: errors[name],
    onChange: (e: { target: { value: string } }) => {
      const { value } = e.target;
      setDraft((d) => ({ ...d, [name]: value }));
      setErrors((found) => ({ ...found, [name]: undefined }));
    },
  });

  function pick(id: string) {
    const chosen = templates.find((t) => t.id === id);
    if (!chosen || (content.trim() && content !== chosen.content && !window.confirm('Remplacer la lettre par ce modèle ?'))) return;
    setTemplate(id);
    setContent(chosen.content);
  }

  async function submit(send: boolean) {
    const found = termsErrors(draft);
    setErrors(found);
    if (Object.keys(found).length) return setError('Corrigez les champs signalés.');
    if (!content.trim()) return setError('Écrivez la lettre.');
    if (send && preview.missing.length) return setError(`Complétez ou retirez ces champs de la lettre : ${preview.missing.join(', ')}.`);
    setBusy(send ? 'send' : 'save');
    setError(null);
    try {
      await onSave({ terms: toTerms(draft), content: content.trim() }, send);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="split split--even">
      <form
        className="panel form"
        aria-label="Conditions et lettre"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
      >
        <h2 className="panel__title">Conditions</h2>
        <TextField label="Poste" maxLength={200} {...field('jobTitle')} />
        <div className="form-row">
          <SelectField
            label="Contrat"
            {...field('contractType')}
            options={(Object.keys(CONTRACT_LABEL) as ContractType[]).map((c) => ({ value: c, label: CONTRACT_LABEL[c] }))}
          />
          <TextField label="Salaire brut mensuel (TND)" inputMode="numeric" {...field('salary')} />
        </div>
        <div className="form-row">
          <TextField label="Premier jour" type="date" {...field('startDate')} />
          {draft.contractType !== 'CDI' && <TextField label="Fin du contrat" type="date" {...field('endDate')} />}
          <TextField label="Période d’essai en mois (facultatif)" inputMode="numeric" {...field('trialMonths')} />
        </div>
        <div className="form-row">
          <TextField label="Lieu" maxLength={200} {...field('location')} />
          <TextField label="Réponse attendue avant le" type="date" {...field('answerBy')} />
        </div>
        <TextAreaField label="Avantages (facultatif)" rows={2} maxLength={1000} {...field('benefits')} />

        <h2 className="panel__title">Lettre</h2>
        {templates.length > 0 && (
          <SelectField
            label="Modèle"
            placeholder="Choisir un modèle"
            value={template}
            onChange={(e) => pick(e.target.value)}
            options={templates.map((t) => ({ value: t.id, label: t.name }))}
          />
        )}
        <TextAreaField label="Texte de la lettre" rows={14} maxLength={LETTER_MAX} value={content} onChange={(e) => setContent(e.target.value)} hint={FIELDS_HINT} />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="detail-actions">
          <Button loading={busy === 'send'} disabled={busy !== null} onClick={() => submit(true)}>
            {owner ? 'Envoyer au candidat' : 'Demander la validation'}
          </Button>
          <Button type="submit" variant="ghost" loading={busy === 'save'} disabled={busy !== null}>
            Enregistrer le brouillon
          </Button>
          {onCancel && (
            <Button variant="quiet" disabled={busy !== null} onClick={onCancel}>
              Annuler
            </Button>
          )}
        </div>
        {!owner && <p className="field__hint">Un propriétaire de l’entreprise relit la proposition avant son envoi.</p>}
      </form>
      <section className="panel sticky" aria-label="Aperçu de la lettre">
        <h2 className="panel__title">Aperçu</h2>
        {preview.missing.length > 0 && <Alert tone="warning">{`Champs à compléter ou à retirer : ${preview.missing.join(', ')}.`}</Alert>}
        <LetterText text={preview.text} />
      </section>
    </div>
  );
}
