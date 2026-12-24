import { useMemo } from 'react';

/** Flux affichable d'une piste (ou rien) : change seulement quand la piste change. */
export const useTracksStream = (track: MediaStreamTrack | null) => useMemo(() => (track ? new MediaStream([track]) : null), [track]);
