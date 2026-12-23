import { useState, type FormEvent } from 'react';
import { supportApi } from '../api/support';
import { Button } from '../components/ui/Button';
import { TextAreaField, TextField } from '../components/ui/Field';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../components/ui/States';
import { Tag } from '../components/ui/Tag';
import { useToast } from '../components/ui/toast';
import { toUiError } from '../lib/errors';
import { formatDateShort, SUPPORT_STATUS } from '../lib/format';
import { useAsync, useDocumentTitle } from '../lib/useAsync';

/** FE-SUP-01 : FAQ, formulaire de contact et suivi de ses demandes. */
export function HelpPage() {
  useDocumentTitle('Aide');
  const notify = useToast();
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const faq = useAsync(() => supportApi.faq(query), [query]);
  const mine = useAsync(() => supportApi.mine(), []);
  const [form, setForm] = useState<{ subject: string; message: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!form?.subject.trim() || !form.message.trim()) {
      setError('Indiquez un sujet et un message.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      const request = await supportApi.send(form.subject.trim(), form.message.trim());
      mine.setData((list) => [request, ...(list ?? [])]);
      setForm(null);
      notify('Demande envoyée au support.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Aide</h1>
          <p className="page-head__text">Cherchez une réponse, ou écrivez-nous.</p>
        </div>
      </header>
      <form
        className="detail-actions"
        style={{ alignItems: 'end' }}
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(draft.trim());
        }}
      >
        <TextField label="Votre question" type="search" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <Button type="submit" variant="ghost">
          Chercher
        </Button>
      </form>
      <section className="stack" aria-label="Questions fréquentes" style={{ margin: 'var(--space-5) 0' }}>
        {faq.error ? (
          <ErrorState error={faq.error} onRetry={faq.reload} />
        ) : !faq.data ? (
          <SkeletonRows rows={3} />
        ) : faq.data.length === 0 ? (
          <EmptyState title="Aucun article trouvé">Essayez un autre mot, ou contactez le support.</EmptyState>
        ) : (
          faq.data.map((a) => (
            <details key={a.id} className="panel">
              <summary className="cell-strong">{a.question}</summary>
              <p style={{ whiteSpace: 'pre-line' }}>{a.answer}</p>
            </details>
          ))
        )}
      </section>
      {form ? (
        <form className="panel form" onSubmit={send} noValidate>
          <h2 className="panel__title">Contacter le support</h2>
          <TextField label="Sujet" maxLength={150} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} autoFocus />
          <TextAreaField label="Message" rows={6} maxLength={3000} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
          {error && <Alert tone="error">{error}</Alert>}
          <div className="detail-actions">
            <Button type="submit" loading={sending}>
              Envoyer
            </Button>
            <Button variant="ghost" disabled={sending} onClick={() => (setForm(null), setError(null))}>
              Annuler
            </Button>
          </div>
        </form>
      ) : (
        <Button onClick={() => setForm({ subject: '', message: '' })}>Contacter le support</Button>
      )}
      {mine.data && mine.data.length > 0 && (
        <section className="stack" style={{ marginTop: 'var(--space-6)' }} aria-labelledby="requests-title">
          <h2 className="section-title" id="requests-title">
            Mes demandes
          </h2>
          {mine.data.map((r) => (
            <article key={r.id} className="panel">
              <h3 className="cell-strong">
                {r.subject} <Tag tone={SUPPORT_STATUS[r.status].tone}>{SUPPORT_STATUS[r.status].label}</Tag>
              </h3>
              <p className="muted">Envoyée le {formatDateShort(r.createdAt)}</p>
              <p style={{ whiteSpace: 'pre-line' }}>{r.message}</p>
              {r.reply && (
                <Alert tone="info">
                  <span style={{ whiteSpace: 'pre-line' }}>{r.reply}</span>
                </Alert>
              )}
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
