import type { CallNotesControl } from '../../lib/useCallNotes';
import { Button } from '../ui/Button';
import { Alert } from '../ui/States';

/** FE-NOTES-01 — demander, accepter, refuser ou arrêter les notes de l'IA, avant et pendant l'appel. */
export function CallNotesBar({ notes, recruiter }: { notes: CallNotesControl; recruiter: boolean }) {
  const { state, error } = notes;
  if (!state) return null;
  return (
    <>
      {recruiter ? <CompanySide notes={notes} state={state} /> : <CandidateSide notes={notes} state={state} />}
      {state.status === 'AGREED' && notes.lost > 0 && (
        <Alert tone="warning">{`Passages de votre micro qui n’ont pas pu être notés : ${notes.lost}`}</Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </>
  );
}

type Side = { notes: CallNotesControl; state: NonNullable<CallNotesControl['state']> };

function InProgress({ notes }: { notes: CallNotesControl }) {
  return (
    <Alert
      tone="info"
      title="L’IA prend des notes"
      action={
        <Button variant="ghost" loading={notes.busy === 'stop'} onClick={notes.stop}>
          Arrêter les notes
        </Button>
      }
    >
      Ce que chacun dit est transcrit. Le son et l’image ne sont pas gardés.
    </Alert>
  );
}

function CompanySide({ notes, state }: Side) {
  const { status, available } = state;
  if (status === 'AGREED') return <InProgress notes={notes} />;
  if (status === 'REQUESTED') return <Alert tone="neutral">Notes de l’IA proposées : le candidat n’a pas encore répondu.</Alert>;
  if (status === 'REFUSED' || status === 'ERASED') {
    return <Alert tone="neutral">Le candidat ne souhaite pas de notes de l’IA. Ce choix ne doit pas compter contre lui.</Alert>;
  }
  if (!available) return null;
  return (
    <Alert
      tone="neutral"
      title={status === 'STOPPED' ? 'Notes de l’IA arrêtées' : 'Des notes prises par l’IA ?'}
      action={
        <Button variant="ghost" loading={notes.busy === 'request'} onClick={notes.request}>
          {status === 'STOPPED' ? 'Proposer de reprendre' : 'Proposer au candidat'}
        </Button>
      }
    >
      Si le candidat est d’accord, l’échange est transcrit, puis résumé avec des citations. Vous restez seul à évaluer.
    </Alert>
  );
}

function CandidateSide({ notes, state }: Side) {
  const { status, agreedAt, retentionDays } = state;
  if (status === 'AGREED') return <InProgress notes={notes} />;
  if (status === 'REQUESTED') {
    return (
      <section className="call-consent" aria-labelledby="call-consent-title">
        <h2 className="call-consent__title" id="call-consent-title">
          Acceptez-vous que l’IA prenne des notes ?
        </h2>
        <ul>
          <li>Ce que vous dites est transformé en texte, puis résumé pour le recruteur. Le son et l’image ne sont pas gardés.</li>
          <li>L’IA ne vous note pas et ne juge ni votre voix, ni vos émotions. Un recruteur vous évalue.</li>
          <li>{`Vous pouvez arrêter à tout moment, relire le texte et l’effacer. Il disparaît au bout de ${retentionDays} jours.`}</li>
          <li>Si vous refusez, l’entretien se passe normalement.</li>
        </ul>
        <span className="detail-actions">
          <Button loading={notes.busy === 'agree'} disabled={notes.busy !== null} onClick={() => notes.answer(true)}>
            Accepter les notes
          </Button>
          <Button variant="ghost" loading={notes.busy === 'refuse'} disabled={notes.busy !== null} onClick={() => notes.answer(false)}>
            Refuser
          </Button>
        </span>
      </section>
    );
  }
  if (status === 'STOPPED') return <Alert tone="neutral">Le recruteur a arrêté les notes de l’IA.</Alert>;
  if (status !== 'REFUSED') return null;
  return (
    <Alert
      tone="neutral"
      action={
        <Button variant="quiet" loading={notes.busy === 'agree'} onClick={() => notes.answer(true)}>
          {agreedAt ? 'Reprendre les notes' : 'Accepter finalement'}
        </Button>
      }
    >
      {agreedAt ? 'Vous avez arrêté les notes de l’IA.' : 'Vous avez refusé les notes de l’IA. L’entretien se passe normalement.'}
    </Alert>
  );
}
