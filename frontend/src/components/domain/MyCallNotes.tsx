import { callNotesApi, type MyCallNotes as Notes } from '../../api/callNotes';
import { formatDate, formatDateTime } from '../../lib/format';
import { useAction } from '../../lib/useAction';
import { Button } from '../ui/Button';
import { Alert } from '../ui/States';
import { useToast } from '../ui/toast';
import { CallTranscript } from './CallTranscript';

/** FE-NOTES-03 — le candidat relit ce que l'IA a noté de son entretien, et peut tout effacer. */
export function MyCallNotes({ notes, onErased }: { notes: Notes; onErased: () => void }) {
  const notify = useToast();
  const { busy, error, run } = useAction();
  const { passages, points } = notes;
  if (notes.status === 'ERASED') return <p className="muted">Vous avez effacé les notes de l’IA de votre entretien.</p>;
  if (passages.length === 0) return null;

  function erase() {
    if (!window.confirm('Effacer le texte et le résumé, aussi pour l’entreprise ? Cette action est définitive.')) return;
    void run('erase', async () => {
      await callNotesApi.erase(notes.applicationId, notes.round);
      onErased();
      notify('Notes effacées.');
    });
  }

  return (
    <section className="stack" aria-label="Notes de l’IA sur votre entretien">
      <h3 className="detail-sub">Notes de l’IA sur votre entretien</h3>
      <p className="muted">{`Entretien du ${formatDateTime(passages[0].saidAt)}. Ces notes seront effacées le ${formatDate(notes.deleteAfter)}.`}</p>
      {points.length > 0 && (
        <ul className="career">
          {points.map((point) => (
            <li key={point.quote.passage + point.quote.text} translate="no">
              {point.summary ?? <q>{point.quote.text}</q>}
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary>Lire tout l’échange</summary>
        <CallTranscript passages={passages} viewer="candidate" />
      </details>
      <span className="detail-actions">
        <Button variant="ghost" loading={busy === 'erase'} onClick={erase}>
          Effacer ces notes
        </Button>
      </span>
      <p className="field__hint">L’avis que le recruteur a écrit lui-même n’est pas effacé.</p>
      {error && <Alert tone="error">{error}</Alert>}
    </section>
  );
}
