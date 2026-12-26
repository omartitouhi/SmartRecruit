import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { campaignsApi, type Campaign, type CampaignRecipient } from '../../api/campaigns';
import { jobsApi } from '../../api/jobs';
import { talentPoolApi } from '../../api/talents';
import { StatTile } from '../../components/charts/StatTile';
import { CandidateAvatar } from '../../components/domain/CandidateAvatar';
import { Button, ButtonLink } from '../../components/ui/Button';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { translate } from '../../i18n/translate';
import { formatDate, formatDateShort, pluralize } from '../../lib/format';
import { fillTemplate } from '../../lib/messageTemplate';
import { useAction } from '../../lib/useAction';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

const defaultMessage = () =>
  [
    translate('Bonjour {prenom},'),
    translate('Votre profil nous avait plu. Nous avons une nouvelle opportunité qui pourrait vous convenir. Seriez-vous partant·e pour en parler ?'),
  ].join('\n\n');

/** FE-CAMP-01 — Écrire à toute une liste du vivier et suivre les réponses. `?list=` ouvre l'écriture, `?id=` un message envoyé. */
export function CampaignsPage() {
  useDocumentTitle('Messages au vivier');
  const [params, setParams] = useSearchParams();
  const campaigns = useAsync(() => campaignsApi.list(), []);
  const writing = params.has('list');
  const selected = campaigns.data?.find((c) => c.id === params.get('id')) ?? campaigns.data?.[0];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Messages au vivier</h1>
          <p className="page-head__text">Écrivez à toute une liste en une fois. Chaque candidat répond en un clic, et ne reçoit qu’un message de vous par semaine.</p>
        </div>
        {!writing && <Button onClick={() => setParams({ list: '' })}>Écrire un message</Button>}
      </header>
      <div className="stack">
        {writing && (
          <CampaignForm
            initialList={params.get('list') ?? ''}
            onCancel={() => setParams({})}
            onSent={(campaign) => {
              campaigns.setData((all) => [campaign, ...(all ?? [])]);
              setParams({ id: campaign.id });
            }}
          />
        )}
        {campaigns.error ? (
          <ErrorState error={campaigns.error} onRetry={campaigns.reload} />
        ) : !campaigns.data ? (
          <div className="panel">
            <SkeletonRows rows={4} />
          </div>
        ) : !selected ? (
          !writing && <EmptyState title="Aucun message envoyé">Choisissez une liste du vivier et écrivez à tous ses candidats.</EmptyState>
        ) : (
          !writing && (
            <div className="split campaigns">
              <div className="panel panel--flush">
                <ul className="campaign-list">
                  {campaigns.data.map((c) => (
                    <li key={c.id}>
                      <button type="button" aria-pressed={c.id === selected.id} onClick={() => setParams({ id: c.id })}>
                        <span className="cell-strong" translate="no">
                          {c.subject}
                        </span>
                        <span className="muted">
                          <span translate="no">{c.listName}</span> <span>{`· ${formatDateShort(c.sentAt)}`}</span>
                        </span>
                        <span className="muted">{`Partants : ${c.interested} sur ${c.recipients}`}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <CampaignDetail key={selected.id} campaign={selected} />
            </div>
          )
        )}
      </div>
    </div>
  );
}

function CampaignForm({ initialList, onSent, onCancel }: { initialList: string; onSent: (campaign: Campaign) => void; onCancel: () => void }) {
  const notify = useToast();
  const lists = useAsync(() => talentPoolApi.lists(), []);
  const jobs = useAsync(() => jobsApi.search({ companyId: 'me', size: 50 }), []);
  const [form, setForm] = useState({ listId: initialList, tag: '', jobId: '', subject: '', message: defaultMessage() });
  const { busy, error, setError, run } = useAction();
  const list = lists.data?.find((l) => l.id === form.listId);
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })) });

  if (lists.error) return <ErrorState error={lists.error} onRetry={lists.reload} />;
  if (lists.data && !lists.data.some((l) => l.candidates)) {
    return (
      <EmptyState title="Votre vivier est vide" action={<ButtonLink to="/recruiter/talents">Ouvrir la CVthèque</ButtonLink>}>
        Ajoutez des candidats à une liste du vivier avant de leur écrire.
      </EmptyState>
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!list) return setError('Choisissez la liste à qui écrire.');
    if (!form.subject.trim() || !form.message.trim()) return setError('Écrivez l’objet et le message.');
    if (!window.confirm(`Envoyer ce message à la liste « ${list.name} » ? Il ne pourra plus être modifié.`)) return;
    void run('send', async () => {
      const { campaign, skipped } = await campaignsApi.send({ ...form, tag: form.tag || null, jobId: form.jobId || null });
      notify(skipped ? `Message envoyé. Déjà contactés cette semaine, donc laissés de côté : ${skipped}` : 'Message envoyé.');
      onSent(campaign);
    });
  }

  return (
    <form className="panel form" onSubmit={submit} noValidate>
      <h2 className="panel__title">Nouveau message</h2>
      <div className="campaign-form__row">
        <SelectField
          label="Liste"
          placeholder="Choisir une liste"
          {...field('listId')}
          onChange={(e) => setForm((f) => ({ ...f, listId: e.target.value, tag: '' }))}
          options={(lists.data ?? []).filter((l) => l.candidates).map((l) => ({ value: l.id, label: `${l.name} (${l.candidates})` }))}
        />
        <SelectField label="Tag" placeholder="Toute la liste" {...field('tag')} options={(list?.tags ?? []).map((t) => ({ value: t, label: t }))} />
        <SelectField
          label="Offre à joindre"
          placeholder="Aucune"
          {...field('jobId')}
          options={(jobs.data?.content ?? []).filter((j) => j.status === 'PUBLISHED').map((j) => ({ value: j.id, label: j.title }))}
        />
      </div>
      <TextField label="Objet" maxLength={120} {...field('subject')} />
      <TextAreaField label="Message" rows={7} maxLength={2000} hint="{prenom} devient le prénom de chaque candidat." {...field('message')} />
      <details>
        <summary>Aperçu pour Amira</summary>
        <p className="prewrap" translate="no">
          {fillTemplate(form.message, { prenom: 'Amira' })}
        </p>
      </details>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={busy === 'send'}>
          Envoyer le message
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

function ReplyTag({ recipient }: { recipient: CampaignRecipient }) {
  if (recipient.reply === 'INTERESTED') return <Tag tone="green">Partant·e</Tag>;
  if (recipient.reply === 'DECLINED') return <Tag>Ne donne pas suite</Tag>;
  return recipient.readAt ? <Tag tone="blue">Lu</Tag> : <Tag tone="yellow">Pas encore lu</Tag>;
}

function CampaignDetail({ campaign }: { campaign: Campaign }) {
  const recipients = useAsync(() => campaignsApi.recipients(campaign.id), [campaign.id]);
  return (
    <section className="stack" aria-label="Message envoyé">
      <div className="panel">
        <h2 className="panel__title" translate="no">
          {campaign.subject}
        </h2>
        <p className="panel__sub">{`Envoyé le ${formatDate(campaign.sentAt)} à ${pluralize(campaign.recipients, 'candidat')}`}</p>
        <p className="prewrap" translate="no">
          {campaign.message}
        </p>
        {campaign.jobId && (
          <Link className="text-link" to={`/recruiter/jobs/${campaign.jobId}/candidates`}>
            Voir les candidatures à l’offre jointe
          </Link>
        )}
      </div>
      <div className="tiles">
        <StatTile compact icon="inbox" label="Lus" value={campaign.read} />
        <StatTile compact icon="heart" label="Partants" value={campaign.interested} />
        <StatTile compact icon="reply" label="Sans suite" value={campaign.declined} />
      </div>
      {recipients.error ? (
        <ErrorState error={recipients.error} onRetry={recipients.reload} />
      ) : !recipients.data ? (
        <div className="panel">
          <SkeletonRows rows={3} />
        </div>
      ) : (
        <div className="panel panel--flush">
          <ul className="campaign-recipients">
            {recipients.data.map((r) => (
              <li key={r.id}>
                <span className="candidate-cell">
                  <CandidateAvatar candidate={r.candidate && { ...r.candidate, deleted: false }} />
                  <span>
                    {r.candidate ? (
                      <Link className="text-link" to={`/recruiter/talents?id=${r.candidate.id}`} translate="no">
                        {`${r.candidate.firstName} ${r.candidate.lastName}`}
                      </Link>
                    ) : (
                      <span className="muted">Profil masqué</span>
                    )}
                    {r.replyText && (
                      <span className="campaign-reply prewrap" translate="no">
                        {r.replyText}
                      </span>
                    )}
                  </span>
                </span>
                <ReplyTag recipient={r} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
