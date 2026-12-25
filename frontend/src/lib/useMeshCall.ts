import { useCallback, useEffect, useRef, useState } from 'react';
import { interviewRoomApi } from '../api/interviewRoom';
import { DataHub } from './dataHub';
import { INITIAL_CALL, MeshCall, type CallState } from './meshCall';
import type { LocalMedia } from './useLocalMedia';

/** L'appel, du montage au démontage : pistes locales, partage d'écran et état des autres participants. */
export function useMeshCall(applicationId: string, media: LocalMedia) {
  const [state, setState] = useState<CallState>(INITIAL_CALL);
  const [data] = useState(() => new DataHub());
  const [screen, setScreen] = useState<MediaStreamTrack | null>(null);
  const call = useRef<MeshCall | null>(null);
  const screenRef = useRef<MediaStreamTrack | null>(null);
  const { audio, video, micOn, camOn } = media;
  const latest = useRef({ audio, video, micOn, camOn });
  latest.current = { audio, video, micOn, camOn };

  const stopSharing = useCallback(() => {
    screenRef.current?.stop();
    screenRef.current = null;
    setScreen(null);
  }, []);

  useEffect(() => {
    const now = latest.current;
    const mesh = new MeshCall(interviewRoomApi, applicationId, { micOn: now.micOn, camOn: now.camOn, sharing: false }, setState, data);
    mesh.setTrack('audio', now.audio);
    mesh.setTrack('video', now.video);
    call.current = mesh;
    // Next tick: React's development double mount must not enter the room twice at once.
    const entering = setTimeout(() => void mesh.start());
    // Closing the tab: tell the others now rather than after the server's 20 s of silence.
    const leave = () => mesh.leave();
    window.addEventListener('pagehide', leave);
    return () => {
      clearTimeout(entering);
      window.removeEventListener('pagehide', leave);
      mesh.leave();
      stopSharing();
    };
  }, [applicationId, data, stopSharing]);

  useEffect(() => {
    call.current?.setTrack('audio', audio);
    call.current?.setTrack('video', screen ?? video);
    call.current?.setMedia({ micOn, camOn, sharing: screen !== null });
  }, [audio, video, screen, micOn, camOn]);

  const toggleSharing = useCallback(async () => {
    if (screenRef.current) return stopSharing();
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } } });
      const [track] = stream.getVideoTracks();
      // Sharp text matters more than smooth movement.
      track.contentHint = 'detail';
      // « Arrêter le partage » of the browser's own bar.
      track.addEventListener('ended', stopSharing);
      screenRef.current = track;
      setScreen(track);
    } catch {
      // The picker was closed: nothing to share.
    }
  }, [stopSharing]);

  const say = useCallback((content: string) => call.current?.say(content) ?? Promise.resolve(), []);
  const leave = useCallback(() => call.current?.leave(), []);
  return { state, data, screen, toggleSharing, say, leave };
}
