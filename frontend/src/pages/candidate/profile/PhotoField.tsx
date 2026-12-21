import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { candidatesApi } from '../../../api/candidates';
import { CandidateAvatar } from '../../../components/domain/CandidateAvatar';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/toast';
import { centered, clampCrop, cropSide, MAX_ZOOM, type Crop } from '../../../lib/crop';
import { toUiError } from '../../../lib/errors';
import type { CandidateProfile } from '../../../types';

const TYPES = ['image/jpeg', 'image/png'];
/** Seul le carré recadré est envoyé (bien moins de 2 Mo) : la photo d'un téléphone peut donc être choisie telle quelle. */
const SOURCE_MAX_BYTES = 20 * 1024 * 1024;
/** Côté de l'aperçu et de la photo envoyée, en pixels. */
const SIDE = 512;

function draw(canvas: HTMLCanvasElement, image: ImageBitmap, crop: Crop) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const side = cropSide(image, crop.zoom);
  context.fillStyle = '#fff'; // a transparent PNG becomes a JPEG
  context.fillRect(0, 0, SIDE, SIDE);
  context.drawImage(image, crop.x - side / 2, crop.y - side / 2, side, side, 0, 0, SIDE, SIDE);
}

/** FE-USER-08 — photo du profil : recadrée avant l'envoi, puis enregistrée aussitôt (hors du formulaire). */
export function PhotoField({ profile, onSaved }: { profile: CandidateProfile | null; onSaved: (p: CandidateProfile) => void }) {
  const id = useId();
  const notify = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [crop, setCrop] = useState<Crop>({ x: 0, y: 0, zoom: 1 });
  const [grabbed, setGrabbed] = useState<{ x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (image && canvasRef.current) draw(canvasRef.current, image, crop);
  }, [image, crop]);
  useEffect(() => () => image?.close(), [image]);

  async function pick(file: File | undefined) {
    if (inputRef.current) inputRef.current.value = ''; // the same file can be picked again
    if (!file) return;
    setError(null);
    if (!TYPES.includes(file.type)) return setError('Choisissez une photo JPG ou PNG.');
    if (file.size > SOURCE_MAX_BYTES) return setError('Cette photo est trop lourde : 20 Mo au maximum.');
    try {
      const picked = await createImageBitmap(file);
      setCrop(centered(picked));
      setImage(picked);
    } catch {
      setError('Cette image est illisible. Essayez-en une autre.');
    }
  }

  const change = (next: (c: Crop) => Crop) => image && setCrop((c) => clampCrop(image, next(c)));

  function onPointerMove(e: PointerEvent<HTMLCanvasElement>) {
    if (!grabbed || !image) return;
    const { clientX, clientY } = e;
    const perPixel = cropSide(image, crop.zoom) / (e.currentTarget.clientWidth || SIDE);
    change((c) => ({ ...c, x: c.x - (clientX - grabbed.x) * perPixel, y: c.y - (clientY - grabbed.y) * perPixel }));
    setGrabbed({ x: clientX, y: clientY });
  }

  function onKeyDown(e: KeyboardEvent) {
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? [0, 0];
    if (!image || (!dx && !dy)) return;
    e.preventDefault();
    const step = cropSide(image, crop.zoom) / 20;
    change((c) => ({ ...c, x: c.x + dx * step, y: c.y + dy * step }));
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  const send = () =>
    run(async () => {
      const blob = await new Promise<Blob | null>((resolve) => canvasRef.current!.toBlob(resolve, 'image/jpeg', 0.9));
      if (!blob) throw new Error('canvas');
      onSaved(await candidatesApi.uploadPhoto(new File([blob], 'photo.jpg', { type: 'image/jpeg' })));
      setImage(null);
      notify('Photo enregistrée.');
    });

  const remove = () =>
    run(async () => {
      await candidatesApi.deletePhoto();
      onSaved({ ...profile!, photoUrl: null });
      notify('Photo retirée.');
    });

  return (
    <div className="field photo-field">
      <label className="field__label" htmlFor={id}>
        Photo
      </label>
      {image ? (
        <div className="photo-field__crop">
          <canvas
            ref={canvasRef}
            width={SIDE}
            height={SIDE}
            className="photo-field__canvas"
            role="img"
            tabIndex={0}
            aria-label="Recadrage de la photo : glissez-la, ou déplacez-la avec les flèches du clavier"
            data-grabbed={grabbed ? true : undefined}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture?.(e.pointerId);
              setGrabbed({ x: e.clientX, y: e.clientY });
            }}
            onPointerMove={onPointerMove}
            onPointerUp={() => setGrabbed(null)}
            onPointerCancel={() => setGrabbed(null)}
            onKeyDown={onKeyDown}
          />
          <label className="photo-field__zoom">
            <span className="field__hint">Zoom</span>
            <input
              type="range"
              min={1}
              max={MAX_ZOOM}
              step={0.05}
              value={crop.zoom}
              onChange={(e) => {
                const zoom = Number(e.target.value);
                change((c) => ({ ...c, zoom }));
              }}
            />
          </label>
          <span className="detail-actions">
            <Button loading={busy} onClick={send}>
              Enregistrer la photo
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setImage(null)}>
              Annuler
            </Button>
          </span>
        </div>
      ) : (
        <div className="photo-field__current">
          {profile && <CandidateAvatar candidate={profile} size="lg" />}
          <input
            ref={inputRef}
            id={id}
            type="file"
            className="input"
            accept={TYPES.join(',')}
            disabled={!profile || busy}
            aria-describedby={`${id}-help`}
            onChange={(e) => pick(e.target.files?.[0])}
          />
          {profile?.photoUrl && (
            <Button variant="quiet" loading={busy} onClick={remove}>
              Retirer la photo
            </Button>
          )}
        </div>
      )}
      <span className={error ? 'field__error' : 'field__hint'} id={`${id}-help`} role={error ? 'alert' : undefined}>
        {error ??
          (profile
            ? 'JPG ou PNG. Vous la recadrez avant l’envoi ; les recruteurs la voient avec votre profil.'
            : 'Créez d’abord votre profil pour ajouter une photo.')}
      </span>
    </div>
  );
}
