import { useEffect, useState } from 'react';
import { firstInterviewsApi } from '../../api/firstInterviews';
import { toUiError } from '../../lib/errors';
import { Button } from '../ui/Button';
import { Alert } from '../ui/States';

/** L'enregistrement n'est chargé que si on le demande : chaque écoute par l'équipe est journalisée. */
export function RecordedAnswer({ applicationId, step }: { applicationId: string; step: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  async function load() {
    setBusy(true);
    setError(null);
    try {
      setUrl(URL.createObjectURL(await firstInterviewsApi.recording(applicationId, step)));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  if (url) return <audio className="first-interview__audio" controls autoPlay src={url} aria-label="Enregistrement de la réponse" />;
  return (
    <div className="stack">
      <span>
        <Button variant="ghost" loading={busy} onClick={load}>
          Écouter la réponse
        </Button>
      </span>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
