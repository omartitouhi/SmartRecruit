import { useEffect, useId, useRef, useState } from 'react';
import { assetUrl } from '../../api/client';
import { companiesApi } from '../../api/companies';
import { COVER_TYPES, coverIssue } from '../../lib/coverRules';
import { MAX_PHOTOS } from '../../lib/companyPage';
import { HttpError, toUiError } from '../../lib/errors';
import type { CompanyPhoto } from '../../types';
import { Button } from '../ui/Button';

const move = (photos: CompanyPhoto[], from: number, to: number) => {
  const next = [...photos];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};
const sameOrder = (a: CompanyPhoto[], b: CompanyPhoto[]) => a.length === b.length && a.every((p, i) => p.id === b[i].id);

/**
 * FE-COMP-15 — photos de la page entreprise. L'ordre se change en glissant une photo, ou au clavier avec les
 * boutons Avancer et Reculer ; chaque changement est enregistré aussitôt et annoncé aux lecteurs d'écran.
 */
export function PhotoManager({ companyId, photos, onChange }: {
  companyId: string;
  photos: CompanyPhoto[];
  onChange: (photos: CompanyPhoto[]) => void;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const focusAfterMove = useRef<string | null>(null);
  /** Order shown while dragging; null when it is the saved one. */
  const [draft, setDraft] = useState<CompanyPhoto[] | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const shown = draft ?? photos;
  const full = photos.length >= MAX_PHOTOS;

  // The buttons are disabled while saving, which drops the focus: give it back once they work again.
  useEffect(() => {
    if (busy || !focusAfterMove.current) return;
    listRef.current?.querySelector<HTMLElement>(focusAfterMove.current)?.focus();
    focusAfterMove.current = null;
  }, [busy, photos]);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError(null);
    try {
      setAnnouncement(await action());
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setDraft(null);
      setBusy(false);
    }
  }

  function add(files: File[]) {
    if (inputRef.current) inputRef.current.value = ''; // the same file can be picked again
    if (!files.length) return;
    void run(async () => {
      for (const file of files) {
        const issue = coverIssue(file);
        if (issue) throw new HttpError(400, `« ${file.name} » : ${issue}`);
        onChange(await companiesApi.addPhoto(companyId, file));
      }
      return files.length > 1 ? `${files.length} photos ajoutées.` : 'Photo ajoutée.';
    });
  }

  function saveOrder(next: CompanyPhoto[], message: string) {
    if (sameOrder(next, photos)) {
      setDraft(null);
      return;
    }
    setDraft(next);
    void run(async () => {
      onChange(await companiesApi.reorderPhotos(companyId, next.map((p) => p.id)));
      return message;
    });
  }

  function moveByButton(index: number, delta: -1 | 1) {
    const to = index + delta;
    // At either end the button used is disabled: the other one takes the focus.
    const direction = to === 0 ? 'next' : to === photos.length - 1 ? 'previous' : delta < 0 ? 'previous' : 'next';
    focusAfterMove.current = `[data-photo="${photos[index].id}"] [data-move="${direction}"]`;
    saveOrder(move(photos, index, to), `Photo déplacée en position ${to + 1} sur ${photos.length}.`);
  }

  return (
    <section className="panel form" aria-labelledby={`${id}-title`} aria-busy={busy}>
      <div>
        <h2 className="panel__title" id={`${id}-title`}>
          Photos
        </h2>
        <p className="panel__sub">
          {photos.length} sur {MAX_PHOTOS}. Glissez une photo pour changer l’ordre, ou utilisez ses flèches. Les changements sont enregistrés aussitôt.
        </p>
      </div>
      {shown.length > 0 && (
        <ol
          className="photo-manager"
          ref={listRef}
          // On the list rather than on each photo: a drop in the gap between two counts too.
          onDragOver={(e) => dragged && e.preventDefault()}
          onDrop={(e) => {
            if (!dragged) return;
            e.preventDefault();
            setDragged(null);
            saveOrder(shown, `Photo déplacée en position ${shown.findIndex((p) => p.id === dragged) + 1} sur ${shown.length}.`);
          }}
        >
          {shown.map((photo, i) => (
            <li
              key={photo.id}
              data-photo={photo.id}
              data-dragged={dragged === photo.id || undefined}
              draggable={!busy}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', photo.id);
                setDragged(photo.id);
              }}
              onDragOver={() => {
                if (!dragged) return;
                const from = shown.findIndex((p) => p.id === dragged);
                if (from !== i) setDraft(move(shown, from, i));
              }}
              onDragEnd={() => {
                // Dropped elsewhere: back to the saved order (after a drop, `dragged` is already null).
                if (dragged) setDraft(null);
                setDragged(null);
              }}
            >
              <img src={assetUrl(photo.url)} alt={`Photo ${i + 1}`} draggable={false} />
              <span className="photo-manager__actions">
                <Button variant="quiet" data-move="previous" disabled={busy || i === 0} aria-label={`Avancer la photo ${i + 1}`} title="Avancer" onClick={() => moveByButton(i, -1)}>
                  <span className="flip-rtl">←</span>
                </Button>
                <Button variant="quiet" data-move="next" disabled={busy || i === shown.length - 1} aria-label={`Reculer la photo ${i + 1}`} title="Reculer" onClick={() => moveByButton(i, 1)}>
                  <span className="flip-rtl">→</span>
                </Button>
                <Button
                  variant="quiet"
                  disabled={busy}
                  aria-label={`Supprimer la photo ${i + 1}`}
                  onClick={() =>
                    run(async () => {
                      await companiesApi.deletePhoto(companyId, photo.id);
                      onChange(photos.filter((p) => p.id !== photo.id));
                      return 'Photo supprimée.';
                    })
                  }
                >
                  Supprimer
                </Button>
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="field cover-field">
        <label className="field__label" htmlFor={id}>
          Ajouter des photos
        </label>
        <input
          ref={inputRef}
          id={id}
          type="file"
          multiple
          className="input cover-field__input"
          accept={COVER_TYPES.join(',')}
          disabled={busy || full}
          aria-describedby={`${id}-help`}
          onChange={(e) => add([...(e.target.files ?? [])])}
        />
        <span className={error ? 'field__error' : 'field__hint'} id={`${id}-help`} role={error ? 'alert' : undefined}>
          {error ?? (full ? 'La galerie est complète : supprimez une photo pour en ajouter une autre.' : 'PNG, JPEG ou WebP, 2 Mo au maximum chacune.')}
        </span>
      </div>
      <span className="visually-hidden" aria-live="polite">
        {announcement}
      </span>
    </section>
  );
}
