import { useRef, useState } from 'react';
import { trackerApi, type SentDocumentType, type Tracked } from '../../api/tracker';
import { downloadBlob } from '../../lib/download';
import { formatDate } from '../../lib/format';
import { DOCUMENT_TYPE } from '../../lib/tracker';
import { useAction } from '../../lib/useAction';
import { Button } from '../ui/Button';
import { SelectField } from '../ui/Field';
import { Alert } from '../ui/States';

const TYPES = (Object.keys(DOCUMENT_TYPE) as SentDocumentType[]).map((value) => ({ value, label: DOCUMENT_TYPE[value] }));
const MAX_BYTES = 5 * 1024 * 1024;

/** FE-TRACK-14 : les versions envoyées à l'employeur, gardées telles quelles. */
export function TrackedDocuments({ tracked, onChange }: { tracked: Tracked; onChange: (tracked: Tracked) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [type, setType] = useState<SentDocumentType>('CV');
  const { busy, error, setError, run } = useAction();
  const { id, documents } = tracked;

  function add(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_BYTES) return setError('Ce fichier dépasse 5 Mo : choisissez-en un plus léger.');
    void run('add', async () => onChange(await trackerApi.addDocument(id, type, file)));
  }

  return (
    <section className="panel" aria-labelledby="tracked-documents">
      <h2 className="panel__title" id="tracked-documents">
        Documents envoyés
      </h2>
      <div className="form">
        {documents.length === 0 && <p className="muted">Gardez le CV et la lettre envoyés pour les relire avant l’entretien.</p>}
        <SelectField label="Type de document" options={TYPES} value={type} onChange={(e) => setType(e.target.value as SentDocumentType)} />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="detail-actions">
          <input ref={input} type="file" accept="application/pdf,image/png,image/jpeg" hidden aria-label="Fichier à ajouter"
            onChange={(e) => {
              add(e.target.files?.[0]);
              e.target.value = '';
            }} />
          <Button variant="ghost" loading={busy === 'add'} disabled={busy !== null} onClick={() => input.current?.click()}>
            Ajouter un fichier
          </Button>
          {tracked.coverLetter && (
            <Button variant="quiet" loading={busy === 'letter'} disabled={busy !== null}
              onClick={() => void run('letter', async () => onChange(await trackerApi.addLetterCopy(id)))}>
              Garder ma lettre actuelle
            </Button>
          )}
        </div>
        <p className="field__hint">PDF, JPG ou PNG, 5 Mo au plus.</p>
      </div>
      {documents.length > 0 && (
        <ul className="tracked-items">
          {documents.map((d) => (
            <li key={d.id}>
              <p className="tracked-event__title" translate={d.text === null ? 'no' : undefined}>{d.name}</p>
              <p className="muted">
                <span>{DOCUMENT_TYPE[d.type]}</span> · <span>{formatDate(d.addedAt)}</span>
              </p>
              {d.text !== null && (
                <details className="tracked-text">
                  <summary>Lire la lettre envoyée</summary>
                  <p className="offer-letter" translate="no">{d.text}</p>
                </details>
              )}
              <div className="tracked-items__foot">
                {d.text === null && (
                  <Button variant="quiet" loading={busy === d.id} disabled={busy !== null} aria-label={`Télécharger ${d.name}`}
                    onClick={() => void run(d.id, async () => downloadBlob(d.name, await trackerApi.downloadDocument(id, d.id)))}>
                    Télécharger
                  </Button>
                )}
                <Button variant="quiet" disabled={busy !== null} aria-label={`Supprimer ${d.name}`}
                  onClick={() => {
                    if (window.confirm(`Supprimer « ${d.name} » ?`)) void run('delete', async () => onChange(await trackerApi.deleteDocument(id, d.id)));
                  }}>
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
