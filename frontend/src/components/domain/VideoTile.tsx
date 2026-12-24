import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { initials } from '../../lib/format';
import { MicIcon } from './CallIcons';

/** Vignette d'un participant : son image, ou ses initiales quand la caméra est coupée. Le son passe toujours. */
export function VideoTile({ name, stream, showVideo, muted = false, mirrored = false, fit = 'cover', micOn, note, videoRef, children }: {
  name: string;
  stream: MediaStream | null;
  showVideo: boolean;
  /** Son coupé dans ce navigateur : sa propre image. */
  muted?: boolean;
  mirrored?: boolean;
  /** `contain` : un écran partagé doit rester lisible jusqu'aux bords. */
  fit?: 'cover' | 'contain';
  micOn?: boolean;
  /** État affiché sur l'image, « Connexion… » par exemple. */
  note?: string | null;
  videoRef?: RefObject<HTMLVideoElement | null>;
  children?: ReactNode;
}) {
  const own = useRef<HTMLVideoElement>(null);
  const ref = videoRef ?? own;

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = stream;
    // React does not reliably reflect `muted`, and an unmuted preview would echo.
    video.muted = muted;
    if (stream) void video.play()?.catch(() => undefined);
  }, [ref, stream, muted]);

  return (
    <figure className="tile" data-video={showVideo || undefined}>
      <video
        ref={ref}
        className={`tile__video tile__video--${fit}${mirrored ? ' tile__video--mirrored' : ''}`}
        autoPlay
        playsInline
        hidden={!showVideo}
        aria-label={name}
      />
      {!showVideo && !children && (
        <span className="tile__initials" aria-hidden="true">
          {initials(name)}
        </span>
      )}
      {children}
      {note && (
        <span className="tile__note" role="status">
          {note}
        </span>
      )}
      <figcaption className="tile__name">
        {micOn !== undefined && !micOn && (
          <>
            <MicIcon off size={14} />
            <span className="visually-hidden">Micro coupé</span>
          </>
        )}
        <span>{name}</span>
      </figcaption>
    </figure>
  );
}
