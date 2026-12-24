import { useCallback, useEffect, useRef, useState } from 'react';

export type MediaIssue = 'denied' | 'missing' | 'busy' | 'insecure';

export const MEDIA_ISSUE: Record<MediaIssue, string> = {
  denied: 'L’accès à la caméra ou au micro est refusé. Autorisez-le dans la barre d’adresse du navigateur, puis réessayez.',
  missing: 'Aucune caméra ou aucun micro détecté. Branchez-en un, puis réessayez.',
  busy: 'La caméra ou le micro est déjà utilisé par une autre application. Fermez-la, puis réessayez.',
  insecure: 'Le navigateur n’ouvre la caméra et le micro que sur une adresse sécurisée (https).',
};

type Kind = 'audio' | 'video';

/** Un appareil perdu de nouveau aussi vite ne revient pas tout seul : on le dit au lieu de le rouvrir sans fin. */
const REOPEN_AT_MOST_EVERY_MS = 5000;
/** Chrome ne relance sa capture que si on la redemande, sans toujours signaler le retour de l'appareil. */
const RETRY_EVERY_MS = 1000;
const RETRIES = 8;

const CONSTRAINTS = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
} satisfies Record<Kind, MediaTrackConstraints>;

function issueOf(error: unknown): MediaIssue {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotReadableError' || name === 'AbortError') return 'busy';
  return 'missing';
}

async function open(kind: Kind, deviceId?: string) {
  const constraints = { ...CONSTRAINTS[kind], ...(deviceId ? { deviceId: { exact: deviceId } } : {}) };
  const stream = await navigator.mediaDevices.getUserMedia({ [kind]: constraints });
  return stream.getTracks()[0];
}

/**
 * Caméra et micro de l'utilisateur, ouverts au montage et rendus au démontage. Couper la caméra libère l'appareil
 * (le voyant s'éteint) ; couper le micro le garde ouvert mais muet, pour reprendre la parole sans délai.
 */
export function useLocalMedia() {
  const [audio, setAudio] = useState<MediaStreamTrack | null>(null);
  const [video, setVideo] = useState<MediaStreamTrack | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [issue, setIssue] = useState<MediaIssue | null>(null);
  const [ready, setReady] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const held = useRef<Record<Kind, MediaStreamTrack | null>>({ audio: null, video: null });
  const reopenedAt = useRef<Record<Kind, number>>({ audio: -Infinity, video: -Infinity });
  /** Appareils que l'utilisateur veut allumés mais que le système a retirés ; ils reviennent d'eux-mêmes. */
  const lost = useRef<Record<Kind, { deviceId?: string; retries: number } | null>>({ audio: null, video: null });
  const recover = useRef<(kind: Kind) => Promise<void>>(async () => undefined);
  const mounted = useRef(true);

  const hold = useCallback((kind: Kind, track: MediaStreamTrack | null) => {
    if (!mounted.current) {
      track?.stop();
      return;
    }
    held.current[kind]?.stop();
    held.current[kind] = track;
    lost.current[kind] = null;
    (kind === 'audio' ? setAudio : setVideo)(track);
    // Only the system ends a held track: unplugged, or the browser's capture process restarted.
    track?.addEventListener('ended', () => {
      if (held.current[kind] !== track) return;
      hold(kind, null);
      lost.current[kind] = { deviceId: track.getSettings().deviceId, retries: RETRIES };
      if (performance.now() - reopenedAt.current[kind] < REOPEN_AT_MOST_EVERY_MS) setIssue('busy');
      else void recover.current(kind);
    });
  }, []);

  recover.current = async (kind) => {
    const wanted = lost.current[kind];
    if (!wanted) return;
    try {
      const track = await open(kind, wanted.deviceId);
      // The user may have switched it on by hand meanwhile.
      if (lost.current[kind] !== wanted) return track.stop();
      reopenedAt.current[kind] = performance.now();
      hold(kind, track);
      if (mounted.current && !lost.current.audio && !lost.current.video) setIssue(null);
    } catch (error) {
      if (!mounted.current || lost.current[kind] !== wanted) return;
      setIssue(issueOf(error));
      if (wanted.retries-- > 0) setTimeout(() => void recover.current(kind), RETRY_EVERY_MS);
    }
  };

  // Plugged in again, even minutes later: the browser tells.
  useEffect(() => {
    const devices = navigator.mediaDevices;
    const back = () => {
      void recover.current('audio');
      void recover.current('video');
    };
    devices?.addEventListener?.('devicechange', back);
    return () => devices?.removeEventListener?.('devicechange', back);
  }, []);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setIssue('insecure');
      setReady(true);
      return;
    }
    let found: MediaIssue | null = null;
    // One after the other: a laptop without a camera must still get its microphone.
    for (const kind of ['audio', 'video'] as const) {
      if (held.current[kind]) continue;
      try {
        hold(kind, await open(kind));
      } catch (error) {
        found = issueOf(error);
        if (found === 'missing') lost.current[kind] = { retries: 0 };
      }
    }
    const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    if (!mounted.current) return;
    setDevices(list.filter((d) => d.deviceId));
    setIssue(found);
    setReady(true);
  }, [hold]);

  useEffect(() => {
    mounted.current = true;
    const tracks = held.current;
    const waiting = lost.current;
    void start();
    return () => {
      mounted.current = false;
      for (const kind of ['audio', 'video'] as const) {
        tracks[kind]?.stop();
        tracks[kind] = null;
        waiting[kind] = null;
      }
    };
  }, [start]);

  useEffect(() => {
    if (audio) audio.enabled = micOn;
  }, [audio, micOn]);

  const choose = useCallback(async (kind: Kind, deviceId?: string) => {
    try {
      hold(kind, await open(kind, deviceId));
      if (mounted.current) setIssue(null);
    } catch (error) {
      if (mounted.current) setIssue(issueOf(error));
    }
  }, [hold]);

  const toggleCam = useCallback(() => {
    if (held.current.video) hold('video', null);
    else void choose('video');
  }, [choose, hold]);

  const toggleMic = useCallback(() => {
    if (held.current.audio) setMicOn((on) => !on);
    else {
      setMicOn(true);
      void choose('audio');
    }
  }, [choose]);

  return {
    audio, video, devices, issue, ready,
    micOn: micOn && audio !== null,
    camOn: video !== null,
    toggleMic, toggleCam, choose, retry: start,
  };
}

export type LocalMedia = ReturnType<typeof useLocalMedia>;
