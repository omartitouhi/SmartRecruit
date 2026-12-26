import { useState } from 'react';
import { Link } from 'react-router-dom';
import { companyMessagesApi, type CampaignReply, type CompanyMessage } from '../../api/campaigns';
import { Button, ButtonLink } from '../../components/ui/Button';
import { TextAreaField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { formatDate } from '../../lib/format';
import { useAction } from '../../lib/useAction';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

/** FE-CAMP-02 — Messages d'entreprises qui ont le candidat dans leur vivier, avec une réponse en un clic. */
export function CompanyMessagesPage() {
  useDocumentTitle('Messages des entreprises');
  const messages = useAsync(() => companyMessagesApi.received(), []);
  const update = (id: string, change: Partial<CompanyMessage>) =>
    messages.setData((all) => (all ?? []).map((m) => (m.id === id ? { ...m, ...change } : m)));

  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Messages des entreprises</h1>
          <p className="page-head__text">
            Des entreprises qui ont remarqué votre profil dans la CVthèque. Pour ne plus en recevoir, masquez-le dans <Link to="/candidate/profile">votre profil</Link>.
          </p>
        </div>
      </header>
      {messages.error ? (
        <ErrorState error={messages.error} onRetry={messages.reload} />
      ) : !messages.data ? (
        <PageSkeleton />
      ) : messages.data.length ? (
        <ul className="company-messages">
          {messages.data.map((m) => (
            <Message key={m.id} message={m} onChange={(change) => update(m.id, change)} />
          ))}
        </ul>
      ) : (
        <EmptyState title="Aucun message pour l’instant" action={<ButtonLink to="/candidate/profile">Ouvrir mon profil</ButtonLink>}>
          Rendez votre profil visible dans la CVthèque pour que les entreprises puissent vous écrire.
        </EmptyState>
      )}
    </div>
  );
}

function Message({ message, onChange }: { message: CompanyMessage; onChange: (change: Partial<CompanyMessage>) => void }) {
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(message.replyText ?? '');
  const [editing, setEditing] = useState(!message.reply);
  const { busy, error, run } = useAction();

  function toggle() {
    setOpen(!open);
    if (!open && !message.readAt) {
      onChange({ readAt: new Date().toISOString() });
      // Only the company's counter depends on it.
      companyMessagesApi.markRead(message.id).catch(() => undefined);
    }
  }

  const answer = (reply: CampaignReply) =>
    run(reply, async () => {
      const replyText = text.trim() || null;
      await companyMessagesApi.reply(message.id, reply, replyText);
      onChange({ reply, replyText });
      setEditing(false);
      notify('Réponse envoyée.');
    });

  return (
    <li className="panel">
      <button type="button" className="company-messages__head" aria-expanded={open} onClick={toggle}>
        <span>
          <span className="cell-strong" translate="no">
            {message.subject}
          </span>
          <span className="muted">
            <span translate="no">{message.company}</span> <span>{`· ${formatDate(message.sentAt)}`}</span>
          </span>
        </span>
        {message.reply === 'INTERESTED' ? <Tag tone="green">Vous êtes partant·e</Tag> : message.reply === 'DECLINED' ? <Tag>Vous avez décliné</Tag> : !message.readAt && <Tag tone="blue">Nouveau</Tag>}
      </button>
      {open && (
        <div className="stack company-messages__body">
          <p className="prewrap" translate="no">
            {message.message}
          </p>
          <div className="detail-actions">
            {message.jobId && (
              <ButtonLink variant="ghost" to={`/candidate/jobs/${message.jobId}?src=invitation`}>
                Voir l’offre
              </ButtonLink>
            )}
            <ButtonLink variant="ghost" to={`/candidate/companies/${message.companyId}`}>
              Découvrir l’entreprise
            </ButtonLink>
          </div>
          {editing ? (
            <>
              <TextAreaField label="Un mot pour l’entreprise (facultatif)" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
              {error && <Alert tone="error">{error}</Alert>}
              <div className="detail-actions">
                <Button loading={busy === 'INTERESTED'} disabled={busy !== null} onClick={() => answer('INTERESTED')}>
                  Je suis partant·e
                </Button>
                <Button variant="ghost" loading={busy === 'DECLINED'} disabled={busy !== null} onClick={() => answer('DECLINED')}>
                  Pas pour moi
                </Button>
              </div>
            </>
          ) : (
            <div className="detail-actions">
              {message.replyText && (
                <p className="muted prewrap" translate="no">
                  {message.replyText}
                </p>
              )}
              <Button variant="quiet" onClick={() => setEditing(true)}>
                Changer ma réponse
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
