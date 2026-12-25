import { useState, type FormEvent } from 'react';
import { trackerApi, type Tracked, type TrackedNote } from '../../api/tracker';
import { toUiError } from '../../lib/errors';
import { formatDateTime } from '../../lib/format';
import { Button } from '../ui/Button';
import { TextAreaField } from '../ui/Field';
import { Alert } from '../ui/States';

/** FE-TRACK-04 : les notes du candidat sur une offre, la plus récente en premier. */
export function TrackedNotes({ tracked, onChange }: { tracked: Tracked; onChange: (tracked: Tracked) => void }) {
  const [text, setText] = useState('');
  /** Note en cours de correction. */
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<Tracked>, done?: () => void) {
    setBusy(true);
    setError(null);
    try {
      onChange(await work());
      done?.();
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return setError('Écrivez votre note avant de l’enregistrer.');
    void run(() => (editing ? trackerApi.editNote(tracked.id, editing, text) : trackerApi.addNote(tracked.id, text)), () => {
      setText('');
      setEditing(null);
    });
  }

  function edit(note: TrackedNote | null) {
    setEditing(note?.id ?? null);
    setText(note?.text ?? '');
    setError(null);
  }

  return (
    <section className="panel" aria-labelledby="tracked-notes">
      <h2 className="panel__title" id="tracked-notes">
        Mes notes
      </h2>
      <form className="form" onSubmit={submit}>
        <TextAreaField label={editing ? 'Modifier la note' : 'Nouvelle note'} rows={3} maxLength={5000} value={text}
          hint="Contact, questions à poser, impressions après un échange…" onChange={(e) => setText(e.target.value)} />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="detail-actions">
          <Button type="submit" variant="ghost" loading={busy}>
            {editing ? 'Enregistrer la note' : 'Ajouter la note'}
          </Button>
          {editing && (
            <Button variant="quiet" onClick={() => edit(null)}>
              Annuler
            </Button>
          )}
        </div>
      </form>
      {tracked.notes.length > 0 && (
        <ul className="tracked-items">
          {[...tracked.notes].reverse().map((note) => (
            <li key={note.id}>
              <p className="tracked-note" translate="no">{note.text}</p>
              <div className="tracked-items__foot">
                <span className="muted">{formatDateTime(note.updatedAt)}</span>
                <Button variant="quiet" disabled={busy} onClick={() => edit(note)}>
                  Modifier
                </Button>
                <Button
                  variant="quiet"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm('Supprimer cette note ?')) void run(() => trackerApi.deleteNote(tracked.id, note.id), () => note.id === editing && edit(null));
                  }}
                >
                  Supprimer
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
