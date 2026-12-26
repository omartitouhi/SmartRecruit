import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { assetUrl } from '../../api/client';
import type { CompanyPhoto } from '../../types';
import { Button } from '../ui/Button';

/** FE-COMP-15 — photos de l'entreprise ; un clic les ouvre en plein écran, flèches du clavier pour passer de l'une à l'autre. */
export function CompanyGallery({ photos, companyName }: { photos: CompanyPhoto[]; companyName: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const shown = open === null ? null : photos[open];

  useEffect(() => {
    // The native modal keeps the focus inside, closes on Escape and gives the focus back to the thumbnail.
    if (open !== null && !dialogRef.current?.open) dialogRef.current?.showModal();
  }, [open]);

  if (!photos.length) return null;
  const alt = (index: number) => `${companyName}, photo ${index + 1} sur ${photos.length}`;
  const go = (delta: number) => setOpen((i) => (i === null ? i : (i + delta + photos.length) % photos.length));

  function onKeyDown(e: KeyboardEvent) {
    // In Arabic, the next photo is on the left.
    const forward = document.documentElement.dir === 'rtl' ? -1 : 1;
    if (e.key === 'ArrowRight') go(forward);
    else if (e.key === 'ArrowLeft') go(-forward);
  }

  return (
    <section className="detail-section" aria-labelledby="gallery-title">
      <h2 className="section-title" id="gallery-title">
        En images
      </h2>
      <ul className="gallery">
        {photos.map((photo, i) => (
          <li key={photo.id}>
            <button type="button" className="gallery__item" onClick={() => setOpen(i)} aria-label={`Agrandir la photo ${i + 1} sur ${photos.length}`}>
              <img src={assetUrl(photo.url)} alt="" loading="lazy" />
            </button>
          </li>
        ))}
      </ul>
      <dialog ref={dialogRef} className="lightbox" aria-label={`Photos de ${companyName}`} onClose={() => setOpen(null)} onKeyDown={onKeyDown}>
        {shown && open !== null && (
          <>
            <img src={assetUrl(shown.url)} alt={alt(open)} />
            <div className="lightbox__bar">
              {photos.length > 1 && (
                <Button variant="ghost" onClick={() => go(-1)}>
                  Précédente
                </Button>
              )}
              <span aria-live="polite">
                {open + 1} / {photos.length}
              </span>
              {photos.length > 1 && (
                <Button variant="ghost" onClick={() => go(1)}>
                  Suivante
                </Button>
              )}
              <Button variant="ghost" onClick={() => dialogRef.current?.close()}>
                Fermer
              </Button>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}
