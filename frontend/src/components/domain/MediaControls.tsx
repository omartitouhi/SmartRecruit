import type { ReactNode } from 'react';
import { MEDIA_ISSUE, type LocalMedia } from '../../lib/useLocalMedia';
import { Button } from '../ui/Button';
import { SelectField } from '../ui/Field';
import { Alert } from '../ui/States';
import { CameraIcon, MicIcon } from './CallIcons';

/** Bouton rond de la barre d'appel ; `label` est lu par les lecteurs d'écran et affiché au survol. */
export function CallButton({ label, pressed, tone, badge, onClick, children }: {
  label: string;
  pressed?: boolean;
  tone?: 'off' | 'danger';
  badge?: number;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`call-btn${tone ? ` call-btn--${tone}` : ''}`}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {children}
      {badge ? <span className="call-btn__badge">{badge}</span> : null}
    </button>
  );
}

export function MicCamButtons({ media }: { media: LocalMedia }) {
  return (
    <>
      <CallButton label={media.micOn ? 'Couper le micro' : 'Activer le micro'} tone={media.micOn ? undefined : 'off'} onClick={media.toggleMic}>
        <MicIcon off={!media.micOn} />
      </CallButton>
      <CallButton label={media.camOn ? 'Couper la caméra' : 'Activer la caméra'} tone={media.camOn ? undefined : 'off'} onClick={media.toggleCam}>
        <CameraIcon off={!media.camOn} />
      </CallButton>
    </>
  );
}

/** Problème d'accès aux appareils, et choix du micro et de la caméra quand il y en a plusieurs. */
export function DeviceSettings({ media }: { media: LocalMedia }) {
  const kinds = [
    { kind: 'audio', label: 'Micro', list: media.devices.filter((d) => d.kind === 'audioinput'), track: media.audio },
    { kind: 'video', label: 'Caméra', list: media.devices.filter((d) => d.kind === 'videoinput'), track: media.video },
  ] as const;
  return (
    <>
      {media.issue && (
        <Alert tone="warning" action={<Button variant="ghost" onClick={() => void media.retry()}>Réessayer</Button>}>
          {MEDIA_ISSUE[media.issue]}
        </Alert>
      )}
      {kinds.map(
        ({ kind, label, list, track }) =>
          list.length > 1 &&
          track && (
            <SelectField
              key={kind}
              label={label}
              value={track.getSettings().deviceId}
              onChange={(e) => void media.choose(kind, e.target.value)}
              options={list.map((d, i) => ({ value: d.deviceId, label: d.label || `${label} ${i + 1}` }))}
            />
          ),
      )}
    </>
  );
}
