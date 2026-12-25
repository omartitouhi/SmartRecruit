import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { offersApi } from '../../api/offers';
import { MessageAction } from '../../components/domain/MessageAction';
import { LetterText, OfferHistory, OfferTermsList } from '../../components/domain/OfferLetterView';
import { OnboardingChecklist } from '../../components/domain/OnboardingChecklist';
import { Button, ButtonLink } from '../../components/ui/Button';
import { TextAreaField, TextField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { downloadBlob, slugify } from '../../lib/csv';
import { toUiError } from '../../lib/errors';
import { formatDateTime, formatDay } from '../../lib/format';
import { MY_OFFER_STATUS, OFFER_MESSAGE_MAX } from '../../lib/offers';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { MyOfferLetter } from '../../types';

/** FE-OFFER-02 — lire, accepter, discuter ou décliner une proposition, la signer, puis préparer son arrivée. */
export function MyOfferPage() {
  useDocumentTitle('Proposition d’embauche');
  const applicationId = useParams().applicationId!;
  const notify = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [negotiating, setNegotiating] = useState(false);
  const page = useAsync(async () => {
    const [letters, onboardings] = await Promise.all([offersApi.mine(), offersApi.myOnboardings()]);
    return {
      letter: letters.find((l) => l.applicationId === applicationId) ?? null,
      onboarding: onboardings.find((o) => o.applicationId === applicationId) ?? null,
    };
  }, [applicationId]);

  if (page.error) {
    return (
      <div className="page">
        <ErrorState error={page.error} onRetry={page.reload} />
      </div>
    );
  }
  if (!page.data) return <PageSkeleton />;
  const { letter, onboarding } = page.data;
  if (!letter) {
    return (
      <div className="page">
        <EmptyState title="Aucune proposition pour cette candidature" action={<ButtonLink to="/candidate/applications">Mes candidatures</ButtonLink>}>
          Vous serez prévenu dès que l’entreprise vous en envoie une.
        </EmptyState>
      </div>
    );
  }

  const replace = (next: MyOfferLetter) => page.setData((d) => ({ ...d!, letter: next }));

  async function run(what: string, action: () => Promise<void>) {
    setBusy(what);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  const { status, terms, expired } = letter;
  const answerable = (status === 'SENT' || status === 'NEGOTIATING') && !expired;
  return (
    <div className="page">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/candidate/applications">Mes candidatures</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Proposition d’embauche</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">{`Proposition de ${letter.companyName}`}</h1>
          <p className="page-head__text">
            {`Envoyée par ${letter.signatory} le ${formatDateTime(letter.sentAt)}.`}{' '}
            <Tag tone={expired ? 'red' : MY_OFFER_STATUS[status].tone}>{expired ? 'Délai dépassé' : MY_OFFER_STATUS[status].label}</Tag>
          </p>
        </div>
      </header>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="split">
        <div className="stack stack--lg">
          {status === 'SIGNED' && onboarding && (
            <OnboardingChecklist onboarding={onboarding} onChange={(items) => page.setData((d) => ({ ...d!, onboarding: { ...onboarding, items } }))} />
          )}
          <section className="panel" aria-label="Lettre">
            <LetterText text={letter.text} />
          </section>
        </div>
        <aside className="panel stack" aria-label="Votre réponse">
          <h2 className="panel__title">Votre réponse</h2>
          {status === 'SENT' && !expired && <p>{`Vous pouvez accepter jusqu’au ${formatDay(terms.answerBy)}.`}</p>}
          {status === 'NEGOTIATING' && !expired && <p>Votre demande est envoyée. Vous pouvez toujours accepter la proposition telle quelle.</p>}
          {expired && <p>Le délai est dépassé. Écrivez à l’entreprise depuis votre candidature si vous êtes toujours intéressé.</p>}
          {status === 'REVISING' && <p>L’entreprise prépare une nouvelle version. Vous serez prévenu dès son envoi.</p>}
          {status === 'WITHDRAWN' && <p>L’entreprise a retiré sa proposition. Son explication figure ci-dessous.</p>}
          {status === 'DECLINED' && <p>Vous avez décliné cette proposition.</p>}
          {status === 'SIGNED' && <p>{`Signée par ${letter.signerName} le ${formatDateTime(letter.signedAt)}.`}</p>}

          {status === 'ACCEPTED' && (
            <Signature
              letter={letter}
              onSigned={async (signed) => {
                const arrivals = await offersApi.myOnboardings().catch(() => []);
                page.setData(() => ({ letter: signed, onboarding: arrivals.find((o) => o.applicationId === applicationId) ?? null }));
                notify('Proposition signée. Félicitations !');
              }}
            />
          )}
          {negotiating && answerable && (
            <Negotiation
              letter={letter}
              onSent={(next) => {
                replace(next);
                setNegotiating(false);
                notify('Demande envoyée à l’entreprise.');
              }}
              onCancel={() => setNegotiating(false)}
            />
          )}
          <div className="detail-actions">
            {answerable && !negotiating && (
              <>
                <Button loading={busy === 'accept'} disabled={busy !== null} onClick={() => run('accept', async () => replace(await offersApi.accept(letter.id, letter.revision)))}>
                  Accepter la proposition
                </Button>
                <Button variant="ghost" disabled={busy !== null} onClick={() => setNegotiating(true)}>
                  Discuter des conditions
                </Button>
              </>
            )}
            {!negotiating && ['SENT', 'NEGOTIATING', 'REVISING', 'ACCEPTED'].includes(status) && (
              <MessageAction
                action="Décliner la proposition"
                label="Un mot pour l’entreprise (facultatif)"
                hint="Vous ne pourrez plus revenir sur ce choix."
                send="Décliner la proposition"
                required={false}
                danger
                onSend={async (message) => replace(await offersApi.decline(letter.id, message))}
              />
            )}
            <Button
              variant="ghost"
              loading={busy === 'pdf'}
              disabled={busy !== null}
              onClick={() => run('pdf', async () => downloadBlob(`proposition-${slugify(letter.companyName)}.pdf`, await offersApi.pdf(letter.id)))}
            >
              {status === 'SIGNED' ? 'Télécharger le document signé' : 'Télécharger une copie'}
            </Button>
          </div>
          <h3 className="detail-sub">Conditions</h3>
          <OfferTermsList terms={terms} />
          <h3 className="detail-sub">Historique</h3>
          <OfferHistory history={letter.history} />
        </aside>
      </div>
    </div>
  );
}

function Signature({ letter, onSigned }: { letter: MyOfferLetter; onSigned: (letter: MyOfferLetter) => Promise<void> }) {
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 3) return setError('Saisissez votre nom complet.');
    if (!consent) return setError('Cochez la case pour confirmer votre signature.');
    setBusy(true);
    setError(null);
    try {
      await onSigned(await offersApi.sign(letter.id, letter.revision, name.trim()));
    } catch (err) {
      setError(toUiError(err).message);
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit} noValidate aria-label="Signer la proposition">
      <p>Vous avez accepté. Relisez la lettre, puis signez-la.</p>
      <TextField label="Votre nom complet" autoComplete="name" maxLength={150} value={name} onChange={(e) => setName(e.target.value)} />
      <label className="check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        J’ai lu cette proposition et je la signe
      </label>
      <p className="field__hint">
        Signature électronique simple : votre nom, l’adresse de votre compte et l’heure sont inscrits dans le document signé.
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      <span>
        <Button type="submit" loading={busy}>
          Signer la proposition
        </Button>
      </span>
    </form>
  );
}

function Negotiation({ letter, onSent, onCancel }: { letter: MyOfferLetter; onSent: (letter: MyOfferLetter) => void; onCancel: () => void }) {
  const [message, setMessage] = useState('');
  const [salary, setSalary] = useState('');
  const [startDate, setStartDate] = useState('');
  const [errors, setErrors] = useState<{ message?: string; salary?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = {
      ...(message.trim() ? {} : { message: 'Expliquez votre demande.' }),
      ...(salary && !/^[1-9]\d{0,5}$/.test(salary) ? { salary: 'Indiquez un montant en TND, sans décimales.' } : {}),
    };
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      onSent(await offersApi.negotiate(letter.id, letter.revision, { message: message.trim(), salary: salary ? Number(salary) : null, startDate: startDate || null }));
    } catch (err) {
      setErrors({ form: toUiError(err).message });
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit} noValidate aria-label="Discuter des conditions">
      <TextAreaField
        label="Votre demande"
        rows={4}
        maxLength={OFFER_MESSAGE_MAX}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        error={errors.message}
      />
      <div className="form-row">
        <TextField label="Salaire souhaité en TND (facultatif)" inputMode="numeric" value={salary} onChange={(e) => setSalary(e.target.value)} error={errors.salary} />
        <TextField label="Début souhaité (facultatif)" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
      </div>
      {errors.form && <Alert tone="error">{errors.form}</Alert>}
      <span className="detail-actions">
        <Button type="submit" loading={busy}>
          Envoyer ma demande
        </Button>
        <Button variant="quiet" disabled={busy} onClick={onCancel}>
          Annuler
        </Button>
      </span>
    </form>
  );
}
