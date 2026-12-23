import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { coachingApi } from '../../api/coaching';
import { toUiError } from '../../lib/errors';
import { Button } from '../ui/Button';

const MAX = 1000;
const JOB_PATH = /^\/candidate\/(?:jobs|match|practice)\/([0-9a-f-]{36})/i;

type Message = { from: 'me' | 'assistant'; text: string };

/** FE-CHAT-01 : l'assistant sur toutes les pages candidat. L'historique vit le temps de la session (état du layout). */
export function AssistantChat() {
  const { pathname } = useLocation();
  const jobId = JOB_PATH.exec(pathname)?.[1];
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [messages, open]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setMessages((m) => [...m, { from: 'me', text: message }]);
    setText('');
    setBusy(true);
    let reply: string;
    try {
      reply = (await coachingApi.chat(message, jobId)).reply;
    } catch (err) {
      reply = toUiError(err).message;
    }
    setMessages((m) => [...m, { from: 'assistant', text: reply }]);
    setBusy(false);
  }

  // Pendant un entretien, la bulle couvrirait la barre d'appel.
  if (pathname.startsWith('/interviews/')) return null;

  if (!open) {
    return (
      <Button className="chat-toggle" onClick={() => setOpen(true)}>
        Assistant
      </Button>
    );
  }
  return (
    <section className="chat panel" aria-label="Assistant" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <div className="chat__head">
        <h2 className="panel__title">Assistant</h2>
        <Button variant="quiet" onClick={() => setOpen(false)}>
          Fermer
        </Button>
      </div>
      <div className="chat__log" role="log" aria-live="polite">
        <p className="chat__msg">
          {jobId ? 'Posez-moi une question sur cette offre ou sur votre profil.' : 'Posez-moi une question sur votre profil, ou ouvrez une offre pour en parler.'}
        </p>
        {messages.map((m, i) => (
          <p key={i} className={m.from === 'me' ? 'chat__msg chat__msg--me' : 'chat__msg'}>
            {m.text}
          </p>
        ))}
        {busy && <p className="chat__msg muted">…</p>}
        <div ref={end} />
      </div>
      <form className="chat__form" onSubmit={send}>
        <input className="input" aria-label="Votre question" maxLength={MAX} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        <Button type="submit" loading={busy} disabled={!text.trim()}>
          Envoyer
        </Button>
      </form>
    </section>
  );
}
