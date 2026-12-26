import { useCallback, useEffect, useRef, useState } from 'react';
import { callNotesApi, type CallNotesState } from '../api/callNotes';
import { listen, passageSender } from './passages';
import { useAction } from './useAction';

const REFRESH_MS = 3000;

/** Ce que les deux côtés de la salle savent des notes de l'IA ; `applicationId` null : pas de notes dans cette salle. */
export function useCallNotes(applicationId: string | null) {
  const [state, setState] = useState<CallNotesState | null>(null);
  const [lost, setLost] = useState(0);
  const { busy, error, run } = useAction();
  /** Une réponse partie avant un clic ne doit pas l'effacer de l'écran. */
  const changes = useRef(0);

  useEffect(() => {
    if (!applicationId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      const before = changes.current;
      // A bonus of the call: when it cannot be read, the interview goes on without it.
      const read = await callNotesApi.state(applicationId).catch(() => null);
      if (stopped) return;
      if (read && before === changes.current) setState(read);
      timer = setTimeout(() => void refresh(), REFRESH_MS);
    };
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [applicationId]);

  const act = (key: string, change: (id: string) => Promise<CallNotesState>) =>
    void run(key, async () => {
      changes.current += 1;
      try {
        setState(await change(applicationId!));
      } finally {
        changes.current += 1;
      }
    });

  const onLost = useCallback(() => setLost((n) => n + 1), []);
  return {
    applicationId, state, busy, error, lost, onLost,
    request: () => act('request', (id) => callNotesApi.request(id)),
    answer: (agreed: boolean) => act(agreed ? 'agree' : 'refuse', (id) => callNotesApi.answer(id, agreed)),
    stop: () => act('stop', (id) => callNotesApi.stop(id)),
  };
}

export type CallNotesControl = ReturnType<typeof useCallNotes>;

/** Pendant l'appel : le micro de cette personne est transcrit tant que les notes sont acceptées. */
export function useNoteTaking({ applicationId, state, onLost }: CallNotesControl, track: MediaStreamTrack | null) {
  const active = state?.status === 'AGREED';
  const latest = useRef(active);
  latest.current = active;

  useEffect(() => {
    if (!applicationId || !active || !track) return;
    let stop: ReturnType<typeof listen>;
    try {
      stop = listen(track, passageSender((id, ago, wav) => callNotesApi.addPassage(applicationId, id, ago, wav), onLost));
    } catch {
      // This browser cannot record: the others are still noted.
      onLost();
      return;
    }
    // Leaving the call, or another microphone: the last words count. Notes stopped: they do not.
    return () => stop(latest.current);
  }, [applicationId, active, track, onLost]);
}
