import { useState } from 'react';
import { trackerApi, type Tracked } from '../../api/tracker';
import { toUiError } from '../../lib/errors';
import { Button } from '../ui/Button';
import { TextAreaField } from '../ui/Field';
import { Alert } from '../ui/States';
import { useToast } from '../ui/toast';

const MAX = 5000;

/** FE-TRACK-07 : lettre de motivation pour l'offre : brouillon de l'IA, corrigé puis gardé par le candidat. */
export function TrackedLetter({ tracked, onChange }: { tracked: Tracked; onChange: (tracked: Tracked) => void }) {
  const notify = useToast();
  const saved = tracked.coverLetter ?? '';
  const [letter, setLetter] = useState(saved);
  const [busy, setBusy] = useState<'draft' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const changed = letter.trim() !== saved;

  async function run(action: 'draft' | 'save', work: () => Promise<void>) {
    setBusy(action);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  function draft() {
    if (letter.trim() && !window.confirm('Remplacer votre lettre par un brouillon ?')) return;
    void run('draft', async () => setLetter((await trackerApi.draftLetter(tracked.id)).letter.slice(0, MAX)));
  }

  const save = () =>
    run('save', async () => {
      const next = await trackerApi.saveLetter(tracked.id, letter);
      onChange(next);
      setLetter(next.coverLetter ?? '');
    });

  async function copy() {
    try {
      await navigator.clipboard.writeText(letter);
      notify('Lettre copiée.');
    } catch {
      setError('La copie est bloquée par le navigateur : sélectionnez le texte et copiez-le.');
    }
  }

  return (
    <section className="panel form" aria-labelledby="tracked-letter">
      <h2 className="panel__title" id="tracked-letter">
        Lettre de motivation
      </h2>
      <TextAreaField label="Votre lettre" rows={letter ? 12 : 4} maxLength={MAX} value={letter} readOnly={busy !== null} translate="no"
        hint="L’IA s’appuie sur votre CV et sur l’offre, sans rien inventer. Relisez avant d’envoyer." onChange={(e) => setLetter(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button variant="ghost" loading={busy === 'draft'} disabled={busy !== null} onClick={draft}>
          Rédiger avec l’IA
        </Button>
        {changed && (
          <Button loading={busy === 'save'} disabled={busy !== null} onClick={() => void save()}>
            Enregistrer la lettre
          </Button>
        )}
        {letter.trim() && (
          <Button variant="quiet" onClick={() => void copy()}>
            Copier
          </Button>
        )}
      </div>
    </section>
  );
}
