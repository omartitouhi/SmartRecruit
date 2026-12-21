import { useEffect, useState } from 'react';

/**
 * Image privée, chargée avec le jeton (une balise img ne l'enverrait pas) puis servie par une URL d'objet, libérée au
 * changement d'image et au démontage. `key` identifie l'image (null = aucune) ; `load` doit être une fonction stable.
 * `loading` tant que l'on ne sait pas s'il y a une image à montrer.
 */
export function useBlobUrl(key: string | null, load: (key: string) => Promise<Blob>) {
  const [loaded, setLoaded] = useState<{ key: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!key) return;
    let live = true;
    let url: string | null = null;
    load(key).then(
      (blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        setLoaded({ key, url });
      },
      () => live && setLoaded({ key, url: null }),
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [key, load]);

  const current = key && loaded?.key === key ? loaded : null;
  return { url: current?.url ?? null, loading: Boolean(key) && !current };
}
