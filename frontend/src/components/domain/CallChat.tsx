import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { RoomChatMessage } from '../../api/interviewRoom';
import { toUiError } from '../../lib/errors';
import { formatTime } from '../../lib/format';
import { isLink } from '../../lib/interview';
import { Button } from '../ui/Button';

/** Discussion écrite pendant l'appel : un lien, une orthographe, un mot quand le micro lâche. */
export function CallChat({ messages, myPeerId, onSend }: {
  messages: RoomChatMessage[];
  myPeerId: string | undefined;
  onSend: (content: string) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSend(text.trim());
      setText('');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="call-chat">
      <div className="call-chat__log" ref={log} role="log" aria-label="Discussion" tabIndex={0}>
        {messages.length === 0 && <p className="muted">Les messages sont effacés 24 heures après l’entretien.</p>}
        {messages.map((m) => (
          <div key={m.id} className={`chat__msg${m.from === myPeerId ? ' chat__msg--me' : ''}`}>
            <span className="call-chat__meta muted">
              {m.author} · {formatTime(m.sentAt)}
            </span>
            {isLink(m.content) && !/\s/.test(m.content) ? (
              <a className="text-link" href={m.content} target="_blank" rel="noopener noreferrer">
                {m.content}
              </a>
            ) : (
              m.content
            )}
          </div>
        ))}
      </div>
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <form className="chat__form" onSubmit={send}>
        <input
          className="input"
          aria-label="Votre message"
          placeholder="Votre message"
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
        />
        <Button type="submit" loading={busy} disabled={!text.trim()}>
          Envoyer
        </Button>
      </form>
    </div>
  );
}
