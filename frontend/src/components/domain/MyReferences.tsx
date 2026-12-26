import { useState, type FormEvent } from 'react';
import { referencesApi, type MyReference, type MyReferenceRequest, type ReferenceRelation } from '../../api/references';
import { formatDateShort } from '../../lib/format';
import { REFERENCE_STATUS, RELATION_LABEL } from '../../lib/references';
import { useAction } from '../../lib/useAction';
import { Button } from '../ui/Button';
import { SelectField, TextField } from '../ui/Field';
import { Alert } from '../ui/States';
import { Tag } from '../ui/Tag';
import { useToast } from '../ui/toast';

const EMPTY = { name: '', email: '', relation: 'MANAGER' as ReferenceRelation, workedAt: '' };
const MAX_REFERENCES = 5;
const REMIND_AFTER_MS = 2 * 86_400_000;

/** FE-REF-02 — le candidat cite des personnes, avec son accord pour qu'elles soient contactées, et suit leurs réponses. */
export function MyReferences({ request, open, onChange }: {
  request: MyReferenceRequest;
  /** La candidature attend encore des références. */
  open: boolean;
  onChange: (request: MyReferenceRequest) => void;
}) {
  const notify = useToast();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [consent, setConsent] = useState(false);
  const { busy, error, setError, run } = useAction();
  const { applicationId, references } = request;
  const put = (reference: MyReference) =>
    onChange({ ...request, references: [...references.filter((r) => r.id !== reference.id), reference].sort((a, b) => a.sentAt.localeCompare(b.sentAt)) });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.workedAt.trim() || !/^\S+@\S+\.\S+$/.test(form.email.trim())) {
      return setError('Indiquez le nom, un e-mail valide et l’entreprise.');
    }
    if (!consent) return setError('Cochez la case : nous écrivons à cette personne en votre nom.');
    void run('add', async () => {
      put(await referencesApi.add(applicationId, { ...form, name: form.name.trim(), email: form.email.trim(), workedAt: form.workedAt.trim() }));
      setForm(EMPTY);
      setConsent(false);
      setAdding(false);
      notify('E-mail envoyé. Nous vous dirons si cette personne a répondu.');
    });
  }

  return (
    <section className="stack" aria-labelledby="my-references-title">
      <h3 className="detail-sub" id="my-references-title">
        Vos références
      </h3>
      <p className="muted">{`${request.companyName} demande des références. Nombre souhaité : ${request.wanted}`}</p>
      {references.map((r) => (
        <div key={r.id} className="reference">
          <span className="cell-strong" translate="no">
            {r.name}
          </span>{' '}
          <Tag tone={REFERENCE_STATUS[r.status].tone}>{REFERENCE_STATUS[r.status].label}</Tag>
          <span className="reference__who muted">
            <span>{RELATION_LABEL[r.relation]}</span> · <span translate="no">{r.workedAt}</span> · <span>{`Contacté·e le ${formatDateShort(r.sentAt)}`}</span>
          </span>
          {open && (r.status === 'WAITING' || r.status === 'EXPIRED') && (
            <span className="detail-actions">
              {Date.parse(r.sentAt) < Date.now() - REMIND_AFTER_MS && (
                <Button
                  variant="ghost"
                  loading={busy === `remind-${r.id}`}
                  onClick={() =>
                    void run(`remind-${r.id}`, async () => {
                      put(await referencesApi.remind(applicationId, r.id));
                      notify('Relance envoyée.');
                    })
                  }
                >
                  Relancer
                </Button>
              )}
              <Button
                variant="quiet"
                aria-label={`Retirer ${r.name}`}
                loading={busy === `remove-${r.id}`}
                onClick={() =>
                  void run(`remove-${r.id}`, async () => {
                    await referencesApi.remove(applicationId, r.id);
                    onChange({ ...request, references: references.filter((other) => other.id !== r.id) });
                  })
                }
              >
                Retirer
              </Button>
            </span>
          )}
        </div>
      ))}
      {open && !adding && references.length < MAX_REFERENCES && (
        <span>
          <Button variant={references.length < request.wanted ? 'primary' : 'ghost'} onClick={() => setAdding(true)}>
            Citer une personne
          </Button>
        </span>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {adding && (
        <form className="form" onSubmit={submit} noValidate>
          <TextField label="Nom et prénom" maxLength={120} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          <TextField label="Adresse e-mail" type="email" maxLength={254} value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
          <SelectField
            label="Cette personne était"
            value={form.relation}
            onChange={(e) => setForm((f) => ({ ...f, relation: e.target.value as ReferenceRelation }))}
            options={Object.entries(RELATION_LABEL).map(([value, label]) => ({ value, label }))}
          />
          <TextField
            label="Entreprise où vous travailliez ensemble"
            maxLength={150}
            value={form.workedAt}
            onChange={(e) => setForm((f) => ({ ...f, workedAt: e.target.value }))}
          />
          <label className="check">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>J’ai prévenu cette personne et j’accepte que SmartRecruit lui écrive. Ses réponses iront à l’entreprise, pas à moi.</span>
          </label>
          <div className="detail-actions">
            <Button type="submit" loading={busy === 'add'}>
              Envoyer la demande
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Annuler
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
