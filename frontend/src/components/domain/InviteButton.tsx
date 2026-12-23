import { useState } from 'react';
import { sourcingApi } from '../../api/talents';
import { toUiError } from '../../lib/errors';
import { Button } from '../ui/Button';
import { useToast } from '../ui/toast';

/** Invite un candidat de la CVthèque à postuler : il reçoit une notification, une seule fois par offre. */
export function InviteButton({ jobId, candidateId, name, invited = false }: {
  jobId: string;
  candidateId: string;
  name: string;
  invited?: boolean;
}) {
  const notify = useToast();
  const [done, setDone] = useState(invited);
  const [busy, setBusy] = useState(false);

  async function invite() {
    setBusy(true);
    try {
      await sourcingApi.invite(jobId, candidateId);
      setDone(true);
      notify(`${name} a reçu votre invitation à postuler.`);
    } catch (err) {
      notify(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) return <span className="muted">Invitation envoyée</span>;
  return (
    <Button variant="ghost" loading={busy} aria-label={`Inviter ${name} à postuler`} onClick={invite}>
      Inviter
    </Button>
  );
}
