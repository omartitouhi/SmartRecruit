import { useState, type FormEvent } from 'react';
import { messagesApi } from '../../api/messages';
import { toUiError } from '../../lib/errors';
import { formatDateTime } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { Button } from '../ui/Button';
import { TextAreaField } from '../ui/Field';
import { Alert, SkeletonRows } from '../ui/States';
import { TemplatePicker } from './TemplatePicker';

const MAX = 2000;

/** FE-MSG-01 : échange entre le candidat et l'entreprise, dans une candidature. */
export function MessageThread({ applicationId, viewer, other, templateValues }: {
  applicationId: string;
  viewer: 'candidate' | 'recruiter';
  /** Nom affiché pour l'autre partie. */
  other: string;
  /** Recruteur : valeurs des variables des modèles. */
  templateValues?: { prenom?: string | null; offre?: string | null };
}) {
  const thread = useAsync(() => messagesApi.thread(applicationId), [applicationId]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    setError(null);
    try {
      const sent = await messagesApi.send(applicationId, text.trim());
      thread.setData((t) => ({ open: t?.open ?? true, messages: [...(t?.messages ?? []), sent] }));
      setText('');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <section aria-labelledby={`messages-${applicationId}`}>
      <h3 className="detail-sub" id={`messages-${applicationId}`}>
        Messages
      </h3>
      {thread.error ? (
        <Alert tone="error" action={<Button variant="ghost" onClick={thread.reload}>Réessayer</Button>}>
          {thread.error.message}
        </Alert>
      ) : !thread.data ? (
        <SkeletonRows rows={2} />
      ) : (
        <>
          {thread.data.messages.length === 0 && <p className="muted">Aucun message pour l’instant.</p>}
          <ol className="chat__log thread" aria-label={`Conversation avec ${other}`}>
            {thread.data.messages.map((m) => {
              const mine = m.fromCandidate === (viewer === 'candidate');
              return (
                <li key={m.id} className={mine ? 'chat__msg chat__msg--me' : 'chat__msg'}>
                  <span className="muted">
                    {mine ? (viewer === 'candidate' ? 'Vous' : 'Votre équipe') : other} · {formatDateTime(m.sentAt)}
                  </span>
                  <br />
                  {m.content}
                </li>
              );
            })}
          </ol>
          {thread.data.open ? (
            <form className="form" onSubmit={send}>
              {viewer === 'recruiter' && <TemplatePicker values={templateValues ?? {}} onPick={setText} />}
              <TextAreaField label="Votre message" rows={3} maxLength={MAX} value={text} onChange={(e) => setText(e.target.value)} />
              {error && <Alert tone="error">{error}</Alert>}
              <span>
                <Button type="submit" variant="ghost" loading={sending} disabled={!text.trim()}>
                  Envoyer
                </Button>
              </span>
            </form>
          ) : (
            <p className="field__hint">Cette candidature est terminée : la conversation ne peut plus continuer.</p>
          )}
        </>
      )}
    </section>
  );
}
