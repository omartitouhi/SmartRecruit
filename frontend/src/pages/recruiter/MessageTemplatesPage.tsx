import { useState, type FormEvent } from 'react';
import { messagesApi } from '../../api/messages';
import { Button } from '../../components/ui/Button';
import { TextAreaField, TextField } from '../../components/ui/Field';
import { Alert, ErrorState, SkeletonRows } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { fillTemplate } from '../../lib/messageTemplate';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

const EMPTY = { id: undefined as string | undefined, name: '', content: '' };

/** FE-COMP-04 : modèles de messages, partagés par l'équipe. */
export function MessageTemplatesPage() {
  useDocumentTitle('Modèles de messages');
  const notify = useToast();
  const templates = useAsync(() => messagesApi.templates(), []);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.content.trim()) {
      setError('Donnez un nom et un texte au modèle.');
      return;
    }
    setBusy('save');
    setError(null);
    try {
      const saved = await messagesApi.saveTemplate(form);
      templates.setData((list) => [...(list ?? []).filter((t) => t.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
      setForm(EMPTY);
      notify('Modèle enregistré.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string, name: string) {
    if (!window.confirm(`Supprimer le modèle « ${name} » ?`)) return;
    setBusy(id);
    setError(null);
    try {
      await messagesApi.removeTemplate(id);
      templates.setData((list) => (list ?? []).filter((t) => t.id !== id));
      if (form.id === id) setForm(EMPTY);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Modèles de messages</h1>
          <p className="page-head__text">Partagés avec votre équipe, à choisir en écrivant à un candidat.</p>
        </div>
      </header>
      {templates.error ? (
        <ErrorState error={templates.error} onRetry={templates.reload} />
      ) : (
        <>
          <section className="panel" aria-label="Modèles enregistrés">
            {!templates.data ? (
              <SkeletonRows rows={2} />
            ) : templates.data.length === 0 ? (
              <p className="muted">Aucun modèle. Commencez par une convocation ou un refus.</p>
            ) : (
              <ul className="member-list">
                {templates.data.map((t) => (
                  <li key={t.id} className="member">
                    <span className="member__who">
                      <span className="cell-strong">{t.name}</span>
                      <span className="muted">{t.content.length > 90 ? `${t.content.slice(0, 90)}…` : t.content}</span>
                    </span>
                    <span className="detail-actions">
                      <Button variant="quiet" disabled={busy !== null} onClick={() => setForm({ id: t.id, name: t.name, content: t.content })} aria-label={`Modifier ${t.name}`}>
                        Modifier
                      </Button>
                      <Button variant="quiet" loading={busy === t.id} disabled={busy !== null} onClick={() => remove(t.id, t.name)} aria-label={`Supprimer ${t.name}`}>
                        Supprimer
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <form className="panel form" style={{ marginTop: 'var(--space-5)' }} onSubmit={save} noValidate>
            <h2 className="panel__title">{form.id ? 'Modifier le modèle' : 'Nouveau modèle'}</h2>
            <TextField label="Nom" maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <TextAreaField
              label="Texte"
              rows={7}
              maxLength={2000}
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              hint="{prenom} et {offre} sont remplacés par le prénom du candidat et le titre de l’offre."
            />
            {form.content.includes('{') && (
              <p className="cover-letter__text muted">{fillTemplate(form.content, { prenom: 'Amine', offre: 'Développeur Java' })}</p>
            )}
            {error && <Alert tone="error">{error}</Alert>}
            <div className="detail-actions">
              <Button type="submit" loading={busy === 'save'}>
                Enregistrer
              </Button>
              {form.id && (
                <Button variant="ghost" onClick={() => setForm(EMPTY)}>
                  Annuler
                </Button>
              )}
            </div>
          </form>
        </>
      )}
    </div>
  );
}
