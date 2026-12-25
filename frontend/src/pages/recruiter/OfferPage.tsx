import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { applicationsApi } from '../../api/applications';
import { candidatesApi, fullName } from '../../api/candidates';
import { isOwner } from '../../api/companies';
import { jobsApi } from '../../api/jobs';
import { offersApi, type OfferLetterRequest } from '../../api/offers';
import { useAuth } from '../../auth/context';
import { MessageAction } from '../../components/domain/MessageAction';
import { NoCompany } from '../../components/domain/NoCompany';
import { OfferForm } from '../../components/domain/OfferForm';
import { LetterText, OfferHistory, OfferTermsList } from '../../components/domain/OfferLetterView';
import { OnboardingChecklist } from '../../components/domain/OnboardingChecklist';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { downloadBlob, slugify } from '../../lib/csv';
import { toUiError } from '../../lib/errors';
import { formatDateTime, formatDay } from '../../lib/format';
import { draftFromJob, fillLetter, isOver, OFFER_STATUS, termsDraft } from '../../lib/offers';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { useMyCompany, useTeam } from '../../lib/useCompany';
import type { TeamOfferLetter } from '../../types';

/** FE-OFFER-01 — la proposition d'embauche d'une candidature acceptée, de l'écriture à l'arrivée. */
export function OfferPage() {
  useDocumentTitle('Proposition d’embauche');
  const applicationId = useParams().applicationId!;
  const jobParam = useSearchParams()[0].get('job');
  const { account } = useAuth();
  const notify = useToast();
  const company = useMyCompany();
  const team = useTeam(company.data?.members);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const page = useAsync(async () => {
    const [letters, templates, onboardings] = await Promise.all([
      offersApi.letters(applicationId),
      offersApi.templates(),
      offersApi.onboardings(applicationId),
    ]);
    const jobId = letters[0]?.jobId ?? jobParam;
    if (!jobId) return null;
    const [job, candidateId] = await Promise.all([
      jobsApi.get(jobId),
      letters[0]?.candidateId ?? applicationsApi.forJob(jobId).then((list) => list.find((a) => a.id === applicationId && a.status === 'ACCEPTED')?.candidateId),
    ]);
    if (!candidateId) return null;
    const candidate = await candidatesApi.getCandidate(candidateId).then(fullName, () => 'Profil indisponible');
    return { letters, templates, onboarding: onboardings[0] ?? null, job, candidate };
  }, [applicationId, jobParam]);

  const failure = company.error ?? page.error;
  if (failure) {
    return (
      <div className="page">
        <ErrorState error={failure} onRetry={company.error ? company.reload : page.reload} />
      </div>
    );
  }
  if (!company.loading && !company.data) {
    return (
      <div className="page">
        <NoCompany />
      </div>
    );
  }
  if (page.loading || !company.data) return <PageSkeleton />;
  if (!page.data) {
    return (
      <div className="page">
        <EmptyState title="Aucune proposition ici" action={<ButtonLink to="/recruiter/offers">Voir les propositions</ButtonLink>}>
          Une proposition se prépare depuis le dossier d’un candidat accepté.
        </EmptyState>
      </div>
    );
  }

  const { letters, templates, onboarding, job, candidate } = page.data;
  const [current, ...older] = letters;
  const open = current && !isOver(current.status) ? current : null;
  const past = open ? older : letters;
  const owner = isOwner(company.data, account?.id);
  const names = { candidate, company: company.data.name };
  const nameOf = (id: string) => (id === open?.candidateId || id === past[0]?.candidateId ? candidate : team.data?.find((p) => p.id === id)?.name);

  const replace = (letter: TeamOfferLetter) =>
    page.setData((d) => ({ ...d!, letters: [letter, ...d!.letters.filter((l) => l.id !== letter.id)] }));

  async function save(request: OfferLetterRequest, send: boolean) {
    const saved = open ? await offersApi.edit(open.id, request) : await offersApi.create(applicationId, request);
    replace(saved);
    if (!send) {
      setEditing(false);
      return notify('Brouillon enregistré.');
    }
    const sent = await offersApi.submit(saved.id, saved.revision);
    replace(sent);
    setEditing(false);
    notify(sent.status === 'SENT' ? 'Proposition envoyée au candidat.' : 'Validation demandée à un propriétaire.');
  }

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

  const change = async (action: Promise<TeamOfferLetter>, done: string) => {
    replace(await action);
    notify(done);
  };

  const download = (letter: TeamOfferLetter) =>
    run('pdf', async () => downloadBlob(`proposition-${slugify(candidate)}.pdf`, await offersApi.pdf(letter.id)));

  const editable = !open || open.status === 'DRAFT' || editing;
  return (
    <div className="page">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/recruiter/offers">Propositions d’embauche</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{candidate}</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">{`Proposition pour ${candidate}`}</h1>
          <p className="page-head__text">
            <Link className="text-link" to={`/recruiter/jobs/${job.id}/candidates?id=${applicationId}`}>
              {job.title}
            </Link>{' '}
            {open && <Tag tone={open.expired ? 'red' : OFFER_STATUS[open.status].tone}>{open.expired ? 'Délai dépassé' : OFFER_STATUS[open.status].label}</Tag>}
          </p>
        </div>
      </header>
      {error && <Alert tone="error">{error}</Alert>}

      {open?.status === 'DRAFT' && open.history.at(-1)?.type === 'RETURNED' && (
        <Alert tone="warning" title="À corriger avant l’envoi">
          {open.history.at(-1)!.message}
        </Alert>
      )}
      {open?.sent && (open.status === 'DRAFT' || editing) && (
        <Alert tone="info">Le candidat garde la version précédente sous les yeux, sans pouvoir l’accepter, jusqu’à l’envoi de la nouvelle.</Alert>
      )}

      {editable ? (
        <>
          <OfferForm
            key={open ? `${open.id}-${open.revision}` : 'new'}
            initial={open ? { terms: termsDraft(open.terms), content: open.content } : { terms: draftFromJob(job), content: null }}
            templates={templates}
            names={names}
            owner={owner}
            onSave={save}
            onCancel={editing ? () => setEditing(false) : undefined}
          />
          {open && open.status === 'DRAFT' && !open.sent && (
            <p className="offer-page__more">
              <Button
                variant="quiet"
                loading={busy === 'delete'}
                onClick={() => {
                  if (!window.confirm('Supprimer ce brouillon ?')) return;
                  void run('delete', async () => {
                    await offersApi.remove(open.id);
                    page.setData((d) => ({ ...d!, letters: d!.letters.filter((l) => l.id !== open.id) }));
                    notify('Brouillon supprimé.');
                  });
                }}
              >
                Supprimer le brouillon
              </Button>
            </p>
          )}
          {open?.sent && !editing && <Withdraw letter={open} onDone={change} />}
        </>
      ) : (
        <div className="split">
          <div className="stack stack--lg">
            {open.status === 'SIGNED' && onboarding && (
              <OnboardingChecklist
                onboarding={onboarding}
                team={team.data ?? []}
                onChange={(items) => page.setData((d) => ({ ...d!, onboarding: { ...onboarding, items } }))}
              />
            )}
            <section className="panel" aria-label="Lettre">
              <LetterText text={open.status === 'PENDING_APPROVAL' ? fillLetter(open.content, termsDraft(open.terms), names).text : open.sent!.text} />
            </section>
          </div>
          <aside className="panel stack" aria-label="Suivi de la proposition">
            <h2 className="panel__title">Suivi</h2>
            {open.status === 'SENT' && !open.expired && <p>{`En attente de la réponse du candidat, jusqu’au ${formatDay(open.terms.answerBy)}.`}</p>}
            {open.expired && <p>Le candidat ne peut plus accepter. Envoyez une version avec une nouvelle date, ou retirez la proposition.</p>}
            {open.status === 'NEGOTIATING' && !open.expired && <p>Le candidat demande autre chose. Changez les conditions, ou répondez que vous les gardez.</p>}
            {open.status === 'ACCEPTED' && <p>Le candidat est d’accord. Il lui reste à signer.</p>}
            {open.status === 'SIGNED' && (
              <>
                <p>{`Signée par ${open.signerName} le ${formatDateTime(open.signedAt)}.`}</p>
                <p className="field__hint">
                  Signature électronique simple : faites vérifier sa valeur juridique avant de l’utiliser pour un contrat. Archivez le PDF, il disparaît
                  si le candidat supprime son compte.
                </p>
              </>
            )}
            <div className="detail-actions">
              {open.status === 'PENDING_APPROVAL' &&
                (owner ? (
                  <>
                    <Button
                      loading={busy === 'approve'}
                      onClick={() => run('approve', () => change(offersApi.approve(open.id, open.revision, true), 'Proposition envoyée au candidat.'))}
                    >
                      Valider et envoyer
                    </Button>
                    <MessageAction
                      action="Demander une correction"
                      label="Ce qui est à corriger"
                      send="Renvoyer à l’auteur"
                      onSend={(message) => change(offersApi.approve(open.id, open.revision, false, message), 'Proposition renvoyée à son auteur.')}
                    />
                  </>
                ) : (
                  <p>Un propriétaire de l’entreprise doit la valider avant l’envoi.</p>
                ))}
              {['PENDING_APPROVAL', 'SENT', 'NEGOTIATING'].includes(open.status) && (
                <Button variant="ghost" onClick={() => setEditing(true)}>
                  {open.status === 'PENDING_APPROVAL' ? 'Modifier' : 'Changer les conditions'}
                </Button>
              )}
              {open.status === 'NEGOTIATING' && (
                <MessageAction
                  action="Garder les conditions"
                  label="Votre réponse au candidat"
                  send="Envoyer la réponse"
                  onSend={(message) => change(offersApi.reply(open.id, message), 'Réponse envoyée au candidat.')}
                />
              )}
              {open.sent && open.status !== 'PENDING_APPROVAL' && (
                <Button variant="ghost" loading={busy === 'pdf'} onClick={() => download(open)}>
                  {open.status === 'SIGNED' ? 'Télécharger le document signé' : 'Télécharger une copie'}
                </Button>
              )}
              {open.sent && open.status !== 'SIGNED' && <Withdraw letter={open} onDone={change} />}
            </div>
            <h3 className="detail-sub">Conditions</h3>
            <OfferTermsList terms={open.status === 'PENDING_APPROVAL' ? open.terms : open.sent!.terms} />
            <h3 className="detail-sub">Historique</h3>
            <OfferHistory history={open.history} nameOf={nameOf} />
          </aside>
        </div>
      )}

      {(editable && open && open.history.length > 0) || past.length > 0 ? (
        <section className="panel offer-page__more" aria-label="Échanges précédents">
          <h2 className="panel__title">Échanges précédents</h2>
          {editable && open && open.history.length > 0 && <OfferHistory history={open.history} nameOf={nameOf} />}
          {past.map((letter) => (
            <details key={letter.id} open={!open}>
              <summary className="text-link">{`Proposition du ${formatDay(letter.createdAt.slice(0, 10))}`}</summary>
              <p>
                <Tag tone={OFFER_STATUS[letter.status].tone}>{OFFER_STATUS[letter.status].label}</Tag>
              </p>
              <OfferTermsList terms={letter.sent?.terms ?? letter.terms} />
              <OfferHistory history={letter.history} nameOf={nameOf} />
            </details>
          ))}
        </section>
      ) : null}
    </div>
  );
}

function Withdraw({ letter, onDone }: { letter: TeamOfferLetter; onDone: (action: Promise<TeamOfferLetter>, done: string) => Promise<void> }) {
  return (
    <MessageAction
      action="Retirer la proposition"
      label="Explication pour le candidat"
      send="Retirer la proposition"
      danger
      onSend={(message) => onDone(offersApi.withdraw(letter.id, message), 'Proposition retirée.')}
    />
  );
}
