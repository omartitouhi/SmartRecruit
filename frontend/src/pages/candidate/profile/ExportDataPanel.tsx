import { useState } from 'react';
import { candidatesApi } from '../../../api/candidates';
import { Button } from '../../../components/ui/Button';
import { Alert } from '../../../components/ui/States';
import { downloadBlob } from '../../../lib/download';
import { toUiError } from '../../../lib/errors';

/** Droit d'accès et de portabilité (BE-USER-05, FE-USER-04) : télécharge toutes les données du candidat en JSON. */
export function ExportDataPanel() {
  const [exporting, setExporting] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onExport() {
    setExporting(true);
    setDone(null);
    setError(null);
    try {
      const { file, filename } = await candidatesApi.exportMyData();
      downloadBlob(filename, file);
      setDone(filename);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="export-title">
      <h2 className="panel__title" id="export-title">
        Mes données personnelles
      </h2>
      <p className="panel__sub" style={{ marginBottom: 16 }}>
        Compte, profil, CV analysé, candidatures, messages, entretiens et favoris réunis dans un fichier JSON (RGPD).
      </p>
      <div className="stack">
        <Button variant="ghost" loading={exporting} onClick={onExport}>
          Télécharger mes données
        </Button>
        {done && (
          <Alert tone="success">
            Vos données ont été téléchargées dans le fichier {done}. Une section marquée « unavailable » n’a pas pu
            être récupérée pour le moment : réessayez plus tard pour l’obtenir.
          </Alert>
        )}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </section>
  );
}
