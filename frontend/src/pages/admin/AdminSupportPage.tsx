import { useState, type FormEvent } from 'react';
import { supportApi } from '../../api/support';
import { Button } from '../../components/ui/Button';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { Pager } from '../../components/ui/Pager';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { formatDateShort, ROLE_LABEL, SUPPORT_STATUS } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { SupportRequest, SupportStatus } from '../../types';

const STATUS_OPTIONS = Object.entries(SUPPORT_STATUS).map(([value, s]) => ({ value, label: s.label }));
const EMPTY = { id: undefined as string | undefined, question: '', answer: '' };

/** FE-SUP-01 : demandes au support et articles de la FAQ. */
export function AdminSupportPage() {
  useDocumentTitle('Support');
  const [status, setStatus] = useState<SupportStatus | ''>('OPEN');
  const [page, setPage] = useState(0);
  const requests = useAsync(() => supportApi.requests(status, page), [status, page]);

  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Support</h1>
          <p className="page-head__text">Répondez aux demandes et tenez la FAQ à jour.</p>
        </div>
      </header>
      <SelectField
        label="Demandes"
        placeholder="Toutes"
        value={status}
        onChange={(e) => {
          setStatus(e.target.value as SupportStatus | '');
          setPage(0);
        }}
        options={STATUS_OPTIONS}
      />
      <div className="stack" style={{ marginTop: 'var(--space-4)' }}>
        {requests.error ? (
          <ErrorState error={requests.error} onRetry={requests.reload} />
        ) : !requests.data ? (
          <SkeletonRows rows={3} />
        ) : requests.data.content.length === 0 ? (
          <EmptyState title="Aucune demande">Rien à traiter avec ce filtre.</EmptyState>
        ) : (
          <>
            {requests.data.content.map((r) => (
              <RequestCard key={r.id} request={r} onDone={requests.reload} />
            ))}
            <Pager page={page} totalPages={requests.data.totalPages} onPage={setPage} />
          </>
        )}
      </div>
      <FaqEditor />
    </div>
  );
}

function RequestCard({ request, onDone }: { request: SupportRequest; onDone: () => void }) {
  const notify = useToast();
  const [status, setStatus] = useState<SupportStatus>(request.status === 'OPEN' ? 'IN_PROGRESS' : request.status);
  const [reply, setReply] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await supportApi.handle(request.id, status, reply);
      notify('Demande mise à jour.');
      setReply('');
      onDone();
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="panel">
      <h2 className="panel__title">
        {request.subject} <Tag tone={SUPPORT_STATUS[request.status].tone}>{SUPPORT_STATUS[request.status].label}</Tag>
      </h2>
      <p className="muted">
        {ROLE_LABEL[request.authorRole]}, le {formatDateShort(request.createdAt)}
      </p>
      <p style={{ whiteSpace: 'pre-line' }}>{request.message}</p>
      {request.reply && (
        <Alert tone="info">
          <span style={{ whiteSpace: 'pre-line' }}>{request.reply}</span>
        </Alert>
      )}
      <form className="form" onSubmit={save} noValidate>
        <TextAreaField label="Réponse" rows={3} maxLength={3000} value={reply} onChange={(e) => setReply(e.target.value)} hint={request.reply ? 'Remplace la réponse précédente. Laissez vide pour changer seulement le statut.' : 'Laissez vide pour changer seulement le statut.'} />
        <SelectField label="Statut" value={status} onChange={(e) => setStatus(e.target.value as SupportStatus)} options={STATUS_OPTIONS} />
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" loading={saving}>
          Enregistrer
        </Button>
      </form>
    </article>
  );
}

function FaqEditor() {
  const notify = useToast();
  const faq = useAsync(() => supportApi.faq(), []);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      faq.reload();
      notify(done);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    if (!form.question.trim() || !form.answer.trim()) setError('La question et la réponse sont obligatoires.');
    else void run(() => supportApi.saveArticle(form).then(() => setForm(EMPTY)), 'Article enregistré.');
  }

  function remove(article: { id: string; question: string }) {
    if (!window.confirm(`Supprimer « ${article.question} » ?`)) return;
    void run(async () => {
      await supportApi.removeArticle(article.id);
      setForm((current) => (current.id === article.id ? EMPTY : current)); // another text being written stays
    }, 'Article supprimé.');
  }

  return (
    <section className="panel" style={{ marginTop: 'var(--space-6)' }} aria-labelledby="faq-title">
      <h2 className="panel__title" id="faq-title">
        FAQ
      </h2>
      {faq.error && <ErrorState error={faq.error} onRetry={faq.reload} />}
      <ul className="member-list">
        {(faq.data ?? []).map((a) => (
          <li key={a.id} className="member">
            <span className="member__who">
              <span className="cell-strong">{a.question}</span>
            </span>
            <span className="detail-actions">
              <Button variant="quiet" disabled={busy} onClick={() => setForm({ id: a.id, question: a.question, answer: a.answer })} aria-label={`Modifier ${a.question}`}>
                Modifier
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => remove(a)}
                aria-label={`Supprimer ${a.question}`}
              >
                Supprimer
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <form className="form" onSubmit={save} noValidate>
        <TextField label="Question" maxLength={200} value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} />
        <TextAreaField label="Réponse" rows={5} maxLength={5000} value={form.answer} onChange={(e) => setForm({ ...form, answer: e.target.value })} />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="detail-actions">
          <Button type="submit" loading={busy}>
            {form.id ? 'Modifier l’article' : 'Ajouter l’article'}
          </Button>
          {form.id && (
            <Button variant="ghost" onClick={() => setForm(EMPTY)}>
              Annuler
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}
