import { useState } from 'react';

/** Bandeau décoratif d'une offre ou d'une entreprise ; il disparaît si l'image ne se charge pas. */
export function CoverImage({ src, className = '' }: { src: string; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return null;
  return <img className={`cover ${className}`.trim()} src={src} alt="" onError={() => setFailed(src)} />;
}
