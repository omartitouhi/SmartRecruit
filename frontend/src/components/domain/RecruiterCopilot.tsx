import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { COPILOT_HISTORY_MAX, COPILOT_KNOWN_MAX, COPILOT_MESSAGE_MAX, copilotApi, type CopilotAnswer, type CopilotStatus } from '../../api/copilot';
import { jobOfPath, LIMITATION, sourceLink, splitReply } from '../../lib/copilot';
import { toUiError } from '../../lib/errors';
import { Button } from '../ui/Button';
import { CopilotActionCard } from './CopilotActionCard';

type Entry = { from: 'me'; text: string } | { from: 'copilot'; answer: CopilotAnswer } | { from: 'error'; text: string };

const EXAMPLES = [
  'Quels sont les trois meilleurs candidats, et pourquoi ?',
  'Trouve d’anciens finalistes pour cette offre',
  'Rédige un refus bienveillant pour ceux qui ont échoué au test',
];
const EXAMPLES_ANYWHERE = ['Où en sont mes offres ?', 'Cherche un profil qui a déjà travaillé avec Java'];

/**
 * AI-COPILOT-01 / FE-COPILOT-01 — le copilote sur toutes les pages recruteur. La conversation vit le temps de la session,
 * dans le layout ; le panneau fermé reste monté, pour qu'une action confirmée ne soit jamais proposée deux fois.
 */
export function RecruiterCopilot() {
  const { pathname } = useLocation();
  const jobId = jobOfPath(pathname);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<CopilotStatus | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [conversation, setConversation] = useState(0);
  // Une nouvelle conversation ignore la réponse encore attendue par la précédente.
  const current = useRef(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const lastQuestion = useRef<HTMLParagraphElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // The question on top, so that a long answer and its action are read from their beginning.
    lastQuestion.current?.scrollIntoView?.({ block: 'start' });
  }, [entries, open]);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    copilotApi.status().then(setStatus, () => setStatus(null));
  }, [open]);

  function close() {
    setOpen(false);
    toggle.current?.focus();
  }

  function restart() {
    current.current += 1;
    setConversation(current.current);
    setEntries([]);
    setBusy(false);
    input.current?.focus();
  }

  async function ask(message: string) {
    if (!message || busy) return;
    const asked = current.current;
    const history = entries
      .filter((e) => e.from !== 'error')
      .map((e) => (e.from === 'me' ? { role: 'user' as const, text: e.text } : { role: 'assistant' as const, text: e.answer.reply }))
      .slice(-COPILOT_HISTORY_MAX);
    const sources = entries.flatMap((e) => (e.from === 'copilot' ? e.answer.sources : []));
    // The latest version of each source.
    const known = [...new Map(sources.map((s) => [s.ref, s])).values()].slice(-COPILOT_KNOWN_MAX);
    setEntries((list) => [...list, { from: 'me', text: message }]);
    setText('');
    setBusy(true);
    let entry: Entry;
    try {
      entry = { from: 'copilot', answer: await copilotApi.ask({ message, ...(jobId ? { jobId } : {}), history, known }) };
    } catch (err) {
      entry = { from: 'error', text: toUiError(err).message };
    }
    if (asked !== current.current) return;
    setEntries((list) => [...list, entry]);
    setBusy(false);
  }

  // Pendant un entretien, la bulle couvrirait la barre d'appel.
  const hidden = pathname.startsWith('/interviews/');
  const examples = jobId ? EXAMPLES : EXAMPLES_ANYWHERE;
  return (
    <>
      <button ref={toggle} type="button" className="btn btn--primary chat-toggle" hidden={open || hidden} onClick={() => setOpen(true)}>
        Copilote
      </button>
      <section className="chat chat--copilot panel" aria-label="Copilote" hidden={!open || hidden} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <div className="chat__head">
          <h2 className="panel__title">Copilote</h2>
          <span>
            {entries.length > 0 && (
              <Button variant="quiet" onClick={restart}>
                Nouvelle conversation
              </Button>
            )}
            <Button variant="quiet" onClick={close}>
              Fermer
            </Button>
          </span>
        </div>
        {status?.limitation && <p className="chat__notice">{LIMITATION[status.limitation]}</p>}
        <div className="chat__log" role="log" aria-live="polite" aria-busy={busy}>
          <p className="chat__msg">
            {jobId
              ? 'Posez-moi une question sur cette offre et ses candidatures. Je prépare, vous confirmez.'
              : 'Posez-moi une question sur vos offres ou sur la CVthèque. Je prépare, vous confirmez.'}
          </p>
          {entries.length === 0 && (
            <div className="chat__examples">
              {examples.map((example) => (
                <button key={example} type="button" className="text-link" onClick={() => void ask(example)}>
                  {example}
                </button>
              ))}
            </div>
          )}
          {entries.map((entry, i) =>
            entry.from === 'copilot' ? (
              <Answer key={`${conversation}-${i}`} answer={entry.answer} general={status?.limitation ?? null} />
            ) : (
              <p key={`${conversation}-${i}`} ref={entry.from === 'me' ? lastQuestion : undefined} className={entry.from === 'me' ? 'chat__msg chat__msg--me' : 'chat__msg'}>
                {entry.text}
              </p>
            ),
          )}
          {busy && <p className="chat__msg muted">Je consulte vos données…</p>}
        </div>
        <form
          className="chat__form"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void ask(text.trim());
          }}
        >
          <input
            ref={input}
            className="input"
            aria-label="Votre demande au copilote"
            maxLength={COPILOT_MESSAGE_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Button type="submit" loading={busy} disabled={!text.trim()}>
            Envoyer
          </Button>
        </form>
      </section>
    </>
  );
}

function Answer({ answer, general }: { answer: CopilotAnswer; general: CopilotStatus['limitation'] }) {
  const { reply, sources, actions, limitation, unverifiedNumbers } = answer;
  return (
    <div className="chat__answer">
      <p className="chat__msg">
        {splitReply(reply, sources).map((part, i) =>
          typeof part === 'string' ? (
            part
          ) : (
            <Link key={i} className="text-link" to={sourceLink(part)}>
              {part.label}
            </Link>
          ),
        )}
      </p>
      {limitation && limitation !== general && <p className="chat__notice">{LIMITATION[limitation]}</p>}
      {unverifiedNumbers.length > 0 && (
        <p className="chat__notice">Chiffres absents des données lues, à vérifier : {unverifiedNumbers.join(', ')}</p>
      )}
      {actions.map((action, i) => (
        <CopilotActionCard key={i} action={action} />
      ))}
      {sources.length > 0 && (
        <details className="chat__sources">
          <summary>{`Sources : ${sources.length}`}</summary>
          <ul>
            {sources.map((s) => (
              <li key={s.ref}>
                <Link className="text-link" to={sourceLink(s)}>
                  {s.label}
                </Link>
                {s.detail && <span className="muted"> · {s.detail}</span>}
                {s.evidence.map((line) => (
                  <span key={line} className="chat__evidence muted">
                    {line}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
