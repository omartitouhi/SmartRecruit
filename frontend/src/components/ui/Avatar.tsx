import { useState } from 'react';
import { initials } from '../../lib/format';

/** Photo de profil, ou initiales sur le dégradé de l'avatar si elle manque ou ne se charge pas. */
export function Avatar({ name, photoUrl, size }: { name: string; photoUrl?: string | null; size?: 'lg' }) {
  const [failed, setFailed] = useState<string | null>(null);
  const className = size ? `avatar avatar--${size}` : 'avatar';
  if (photoUrl && failed !== photoUrl) {
    return (
      <img
        className={`${className} avatar--photo`}
        src={photoUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(photoUrl)}
      />
    );
  }
  return (
    <span className={className} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
