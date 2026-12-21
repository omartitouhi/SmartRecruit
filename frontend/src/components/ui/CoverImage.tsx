import { useState } from 'react';

/** Bandeau décoratif : la première des images données qui se charge, ou rien. */
export function CoverImage({ sources, className = '' }: { sources: (string | null | undefined)[]; className?: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const src = sources.find((s) => s && !failed.includes(s));
  if (!src) return null;
  return <img className={`cover ${className}`.trim()} src={src} alt="" onError={() => setFailed((f) => [...f, src])} />;
}
