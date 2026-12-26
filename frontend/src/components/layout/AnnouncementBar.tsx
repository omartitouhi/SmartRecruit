import { useEffect, useState } from 'react';
import { controlApi, type PublicAnnouncement } from '../../api/control';
import { useAuth } from '../../auth/context';
import { Button } from '../ui/Button';
import { Alert } from '../ui/States';

const KEY = 'smartrecruit_announcements_read';

function readIds(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** FE-CTRL-02 : annonces des administrateurs, en haut de chaque page ; une annonce fermée ne revient pas sur cet appareil. */
export function AnnouncementBar() {
  const { account } = useAuth();
  const [announcements, setAnnouncements] = useState<PublicAnnouncement[]>([]);
  const [read, setRead] = useState(readIds);
  const role = account?.role;

  useEffect(() => {
    let current = true;
    // Une annonce illisible ne doit jamais gêner la page.
    controlApi.currentAnnouncements().then(
      (found) => current && Array.isArray(found) && setAnnouncements(found),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [role]);

  const shown = announcements.filter((a) => !read.includes(a.id));
  if (!shown.length) return null;

  function close(id: string) {
    // Seules les annonces en cours restent notées : la liste ne grossit pas.
    const ids = [...read.filter((known) => announcements.some((a) => a.id === known)), id];
    setRead(ids);
    try {
      localStorage.setItem(KEY, JSON.stringify(ids));
    } catch {
      // Stockage bloqué : elle reviendra à la prochaine visite.
    }
  }

  return (
    <div className="announcements">
      {shown.map((a) => (
        <Alert
          key={a.id}
          tone={a.tone === 'WARNING' ? 'warning' : 'info'}
          action={
            <Button variant="quiet" onClick={() => close(a.id)}>
              Fermer
            </Button>
          }
        >
          <span translate="no">{a.message}</span>
        </Alert>
      ))}
    </div>
  );
}
