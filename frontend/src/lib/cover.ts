import { useEffect, useState } from 'react';
import { jobsApi } from '../api/jobs';
import type { Job } from '../types';

/**
 * Couverture d'une offre, chargée avec le jeton (une balise img ne l'enverrait pas) puis servie par une URL d'objet,
 * libérée au changement d'image et au démontage. `loading` tant que l'on ne sait pas s'il y a une image à montrer.
 */
export function useJobCover({ id, coverUrl }: Pick<Job, 'id' | 'coverUrl'>) {
  const [loaded, setLoaded] = useState<{ key: string; url: string | null } | null>(null);
  const key = coverUrl ? `${id} ${coverUrl}` : null;

  useEffect(() => {
    if (!coverUrl) return;
    let live = true;
    let url: string | null = null;
    jobsApi.getCover({ id, coverUrl }).then(
      (blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        setLoaded({ key: `${id} ${coverUrl}`, url });
      },
      () => live && setLoaded({ key: `${id} ${coverUrl}`, url: null }),
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, coverUrl]);

  const current = key && loaded?.key === key ? loaded : null;
  return { url: current?.url ?? null, loading: Boolean(key) && !current };
}
