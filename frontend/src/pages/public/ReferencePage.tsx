import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { referencesApi, type ReferenceCriterion, type ReferenceForm, type WorkAgain } from '../../api/references';
import { RatingField } from '../../components/domain/RatingField';
import { Button } from '../../components/ui/Button';
import { TextAreaField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { formatDate } from '../../lib/format';
import { CRITERION_LABEL, WORK_AGAIN_LABEL } from '../../lib/references';
import { useAction } from '../../lib/useAction';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

type Done = 'answered' | 'refused';

/** FE-REF-03 — formulaire d'une personne citée comme référence, ouvert depuis son e-mail, sans compte. */
export function ReferencePage() {
  useDocumentTitle('Donner une référence');
  const token = useSearchParams()[0].get('token') ?? '';
  const form = useAsync(async () => (token ? referencesApi.form(token) : null), [token]);
  const [done, setDone] = useState<Done | null>(null);

  if (done) {
    return (
      <div className="page page--doc">
        <EmptyState title={done === 'answered' ? 'Merci pour votre réponse' : 'C’est noté'}>
          {done === 'answered' ? 'L’entreprise peut maintenant la lire. Vous pouvez fermer cette page.' : 'Vous ne recevrez plus de message à ce sujet.'}
        </EmptyState>
      </div>
    );
  }
  if (form.loading) return <PageSkeleton />;
  if (form.error && form.error.status !== 404) {
    return (
      <div className="page page--doc">
        <ErrorState error={form.error} onRetry={form.reload} />
      </div>
    );
  }
  if (!form.data) {
    return (
      <div className="page page--doc">
        <EmptyState title="Ce lien n’est plus valable">La réponse est déjà donnée, ou l’entreprise n’en attend plus. Vous n’avez rien à faire.</EmptyState>
      </div>
    );
  }
  return <Questions token={token} form={form.data} onDone={setDone} />;
}

function Questions({ token, form, onDone }: { token: string; form: ReferenceForm; onDone: (done: Done) => void }) {
  const [ratings, setRatings] = useState<Partial<Record<ReferenceCriterion, number>>>({});
  const [strengths, setStrengths] = useState('');
  const [improvements, setImprovements] = useState('');
  const [workAgain, setWorkAgain] = useState<WorkAgain | null>(null);
  const { busy, error, setError, run } = useAction();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!workAgain) return setError('Dites si vous retravailleriez avec cette personne.');
    void run('answer', async () => {
      await referencesApi.answer(token, { ratings, strengths: strengths.trim() || null, improvements: improvements.trim() || null, workAgain });
      onDone('answered');
    });
  }

  function refuse() {
    if (!window.confirm('Ne pas donner de référence ? Le candidat et l’entreprise le sauront, sans explication.')) return;
    void run('refuse', async () => {
      await referencesApi.refuse(token);
      onDone('refused');
    });
  }

  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">{`Votre avis sur ${form.candidateName}`}</h1>
          <p className="page-head__text">
            {form.jobTitle ? `${form.companyName ?? 'Une entreprise'} étudie sa candidature au poste « ${form.jobTitle} ».` : 'Une entreprise étudie sa candidature.'}{' '}
            <span>{`Vous avez travaillé ensemble chez ${form.workedAt}.`}</span>
          </p>
        </div>
      </header>
      <form className="panel form" onSubmit={submit} noValidate>
        <p className="muted">Trois minutes suffisent. Seule l’entreprise lira vos réponses. Laissez vide ce que vous ne pouvez pas juger.</p>
        {(Object.keys(CRITERION_LABEL) as ReferenceCriterion[]).map((key) => (
          <RatingField
            key={key}
            name={key}
            label={CRITERION_LABEL[key]}
            value={ratings[key]}
            onChange={(value) => setRatings((r) => ({ ...r, [key]: value }))}
          />
        ))}
        <TextAreaField label="Ses points forts" rows={3} maxLength={2000} value={strengths} onChange={(e) => setStrengths(e.target.value)} />
        <TextAreaField label="Ce qui l’aiderait à progresser" rows={3} maxLength={2000} value={improvements} onChange={(e) => setImprovements(e.target.value)} />
        <fieldset className="fieldset">
          <legend className="field__label">Retravailleriez-vous avec cette personne ?</legend>
          <div className="choice-group">
            {(Object.keys(WORK_AGAIN_LABEL) as WorkAgain[]).map((key) => (
              <label className="choice" key={key}>
                <input type="radio" name="work-again" checked={workAgain === key} onChange={() => setWorkAgain(key)} />
                <span className="choice__title">{WORK_AGAIN_LABEL[key]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="detail-actions">
          <Button type="submit" size="lg" loading={busy === 'answer'}>
            Envoyer ma réponse
          </Button>
          <Button variant="quiet" loading={busy === 'refuse'} onClick={refuse}>
            Je préfère ne pas répondre
          </Button>
        </div>
        <p className="muted">{`Lien valable jusqu’au ${formatDate(form.expiresAt)}. Une réponse envoyée ne peut plus être changée.`}</p>
      </form>
    </div>
  );
}
