import { useState } from 'react';
import { trackerApi, type MessageDraft, type MessageKind, type Tracked } from '../../api/tracker';
import { MESSAGE_KIND } from '../../lib/tracker';
import { useAction } from '../../lib/useAction';
import { Button } from '../ui/Button';
import { SelectField, TextAreaField, TextField } from '../ui/Field';
import { Alert } from '../ui/States';
import { useToast } from '../ui/toast';

const KINDS = (Object.keys(MESSAGE_KIND) as MessageKind[]).map((value) => ({ value, label: MESSAGE_KIND[value] }));

function likely({ status }: Tracked): MessageKind {
  if (status === 'INTERVIEW') return 'THANK_YOU';
  if (status === 'ACCEPTED') return 'ACCEPT';
  return status === 'OFFER' ? 'NEGOTIATE' : 'FOLLOW_UP';
}

/** FE-TRACK-12 : message au recruteur, rédigé par l'IA et envoyé par le candidat depuis sa messagerie. */
export function TrackedMessage({ tracked }: { tracked: Tracked }) {
  const notify = useToast();
  const { contacts } = tracked;
  const [kind, setKind] = useState(likely(tracked));
  const [contactId, setContactId] = useState(contacts[0]?.id ?? '');
  const [draft, setDraft] = useState<MessageDraft | null>(null);
  const { busy, error, setError, run } = useAction();
  const contact = contacts.find((c) => c.id === contactId);

  async function copy() {
    try {
      await navigator.clipboard.writeText(draft!.body);
      notify('Message copié.');
    } catch {
      setError('La copie est bloquée par le navigateur : sélectionnez le texte et copiez-le.');
    }
  }

  return (
    <section className="panel form" aria-labelledby="tracked-message">
      <h2 className="panel__title" id="tracked-message">
        Écrire au recruteur
      </h2>
      <SelectField label="Message" options={KINDS} value={kind} disabled={busy !== null} onChange={(e) => setKind(e.target.value as MessageKind)} />
      {contacts.length > 0 && (
        <SelectField label="Destinataire" options={[...contacts.map((c) => ({ value: c.id, label: c.name })), { value: '', label: 'Sans nom' }]} value={contact ? contactId : ''}
          disabled={busy !== null} onChange={(e) => setContactId(e.target.value)} />
      )}
      {draft && (
        <>
          <TextField label="Objet" maxLength={200} value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
          <TextAreaField label="Texte du message" rows={10} maxLength={3000} translate="no" value={draft.body}
            hint="Relisez-le : rien ne part tant que vous ne l’envoyez pas vous-même." onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
        </>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button variant="ghost" loading={busy === 'draft'} onClick={() => {
          if (!draft || window.confirm('Remplacer ce message par un nouveau brouillon ?')) {
            void run('draft', async () => setDraft(await trackerApi.draftMessage(tracked.id, kind, contact?.id ?? null)));
          }
        }}>
          {draft ? 'Rédiger à nouveau' : 'Rédiger le message'}
        </Button>
        {draft && (
          <>
            <a className="btn" href={`mailto:${encodeURIComponent(contact?.email ?? '')}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`}>
              Ouvrir dans ma messagerie
            </a>
            <Button variant="quiet" onClick={() => void copy()}>
              Copier le message
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
