import { useId, useState, type FormEvent } from 'react';
import { offersApi, type OnboardingItemRequest } from '../../api/offers';
import { downloadBlob } from '../../lib/csv';
import { toUiError } from '../../lib/errors';
import { formatDay, formatSize, isoDay } from '../../lib/format';
import { documentError, DOCUMENT_TYPES, ITEM_STATUS } from '../../lib/offers';
import type { Onboarding, OnboardingItem } from '../../types';
import { Button } from '../ui/Button';
import { SelectField, TextField } from '../ui/Field';
import { Alert } from '../ui/States';
import { Tag } from '../ui/Tag';
import { useToast } from '../ui/toast';
import { MessageAction } from './MessageAction';

interface Person {
  id: string;
  name: string;
}

/**
 * FE-OFFER-03 — documents à réunir et tâches à faire autour du premier jour.
 * Sans `team`, c'est la vue du candidat : il envoie ses documents et coche ses tâches.
 */
export function OnboardingChecklist({ onboarding, team, onChange }: {
  onboarding: Onboarding;
  team?: Person[];
  onChange: (items: OnboardingItem[]) => void;
}) {
  const { items } = onboarding;
  const [adding, setAdding] = useState(false);
  const done = items.filter((i) => i.status === 'DONE').length;
  const replace = (item: OnboardingItem) => onChange(items.map((i) => (i.id === item.id ? item : i)));

  return (
    <section className="panel" aria-labelledby="arrival-title">
      <div className="panel__head">
        <div>
          <h2 className="panel__title" id="arrival-title">
            {team ? 'Préparer l’arrivée' : 'Préparer mon arrivée'}
          </h2>
          <p className="panel__sub">{`Premier jour le ${formatDay(onboarding.startDate)}`}</p>
          <p className="panel__sub">{`${done} / ${items.length} terminés`}</p>
        </div>
      </div>
      {items.length === 0 && <p className="muted">Rien à préparer pour l’instant.</p>}
      <ul className="arrival">
        {items.map((item) => (
          <ArrivalItem
            key={item.id}
            item={item}
            team={team}
            canRead={onboarding.canReadDocuments}
            onChange={replace}
            onRemove={() => onChange(items.filter((i) => i.id !== item.id))}
          />
        ))}
      </ul>
      {team &&
        (adding ? (
          <AddItem
            team={team}
            startDate={onboarding.startDate}
            onCancel={() => setAdding(false)}
            onAdd={async (request) => {
              const item = await offersApi.addItem(onboarding.id, request);
              onChange([...items, item].sort((a, b) => a.dueOn.localeCompare(b.dueOn)));
              setAdding(false);
            }}
          />
        ) : (
          <Button variant="ghost" onClick={() => setAdding(true)}>
            Ajouter un élément
          </Button>
        ))}
    </section>
  );
}

function ArrivalItem({ item, team, canRead, onChange, onRemove }: {
  item: OnboardingItem;
  team?: Person[];
  canRead: boolean;
  onChange: (item: OnboardingItem) => void;
  onRemove: () => void;
}) {
  const notify = useToast();
  const inputId = useId();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const late = item.status === 'TODO' && item.dueOn < isoDay();
  const mine = team ? !item.forCandidate : item.forCandidate;
  const who = item.forCandidate ? 'Candidat' : (team?.find((p) => p.id === item.assigneeId)?.name ?? 'Un collègue');

  async function run(what: string, action: () => Promise<void>) {
    setBusy(what);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  function send(file: File | undefined) {
    if (!file) return;
    const refused = documentError(file);
    if (refused) return setError(refused);
    void run('upload', async () => {
      onChange(await offersApi.upload(item.id, file));
      notify('Document envoyé.');
    });
  }

  return (
    <li className="arrival__item">
      <div className="arrival__text">
        {item.kind === 'TASK' && mine ? (
          <label className="check">
            <input
              type="checkbox"
              checked={item.status === 'DONE'}
              disabled={busy !== null}
              onChange={(e) => {
                const { checked } = e.target;
                void run('done', async () => onChange(await offersApi.complete(item.id, checked)));
              }}
            />
            <span className="cell-strong">{item.title}</span>
          </label>
        ) : (
          <span className="cell-strong">{item.title}</span>
        )}
        {item.description && <p className="muted">{item.description}</p>}
        <p className="muted">
          {team && `${who} · `}
          {`Pour le ${formatDay(item.dueOn)}`} {late && <Tag tone="red">En retard</Tag>}
        </p>
        {item.comment && <Alert tone="warning">{`À renvoyer : ${item.comment}`}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
      <div className="arrival__side">
        <Tag tone={ITEM_STATUS[item.status].tone}>{!team && item.status === 'SUBMITTED' ? 'En vérification' : ITEM_STATUS[item.status].label}</Tag>
        {item.fileName && canRead && (
          <Button
            variant="quiet"
            loading={busy === 'download'}
            disabled={busy !== null}
            aria-label={`Télécharger ${item.fileName}`}
            onClick={() => run('download', async () => downloadBlob(item.fileName!, await offersApi.download(item.id)))}
          >
            Télécharger ({formatSize(item.fileSize ?? 0)})
          </Button>
        )}
        {!team && item.kind === 'DOCUMENT' && item.status !== 'DONE' && (
          <span className="file-button">
            <input
              id={inputId}
              className="visually-hidden"
              type="file"
              accept={DOCUMENT_TYPES}
              disabled={busy !== null}
              onChange={(e) => {
                send(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <label className="btn btn--ghost" htmlFor={inputId}>
              <span className="visually-hidden">{`${item.title} : `}</span>
              {busy === 'upload' ? 'Envoi…' : item.status === 'SUBMITTED' ? 'Remplacer le document' : 'Envoyer le document'}
            </label>
          </span>
        )}
        {team && canRead && item.status === 'SUBMITTED' && (
          <>
            <Button
              loading={busy === 'accept'}
              disabled={busy !== null}
              aria-label={`Accepter ${item.title}`}
              onClick={() => run('accept', async () => onChange(await offersApi.review(item.id, true)))}
            >
              Accepter
            </Button>
            <MessageAction
              action="Demander un autre document"
              label="Ce qui ne va pas"
              hint="Le candidat lit ce message ; le fichier refusé est supprimé."
              send="Demander un autre document"
              max={500}
              onSend={async (message) => onChange(await offersApi.review(item.id, false, message))}
            />
          </>
        )}
        {team && (canRead || !item.fileName) && (
          <Button
            variant="quiet"
            disabled={busy !== null}
            aria-label={`Supprimer ${item.title}`}
            onClick={() => {
              if (!window.confirm(`Supprimer « ${item.title} » de la liste ?`)) return;
              void run('remove', async () => {
                await offersApi.removeItem(item.id);
                onRemove();
              });
            }}
          >
            Supprimer
          </Button>
        )}
      </div>
    </li>
  );
}

type NewItem = { kind: 'DOCUMENT' | 'TASK'; title: string; who: string; dueOn: string };

function AddItem({ team, startDate, onAdd, onCancel }: {
  team: Person[];
  startDate: string;
  onAdd: (request: OnboardingItemRequest) => Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<NewItem>({ kind: 'TASK', title: '', who: team[0]?.id ?? '', dueOn: startDate });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.title.trim() || !form.dueOn) return setError('Indiquez un titre et une date.');
    setBusy(true);
    setError(null);
    const forCandidate = form.kind === 'DOCUMENT' || !form.who;
    try {
      await onAdd({ kind: form.kind, title: form.title.trim(), description: null, forCandidate, assigneeId: forCandidate ? null : form.who, dueOn: form.dueOn });
    } catch (err) {
      setError(toUiError(err).message);
      setBusy(false);
    }
  }

  return (
    <form className="form offer-action" onSubmit={submit} noValidate aria-label="Nouvel élément">
      <TextField label="Titre" maxLength={150} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
      <div className="form-row">
        <SelectField
          label="Type"
          value={form.kind}
          onChange={(e) => setForm({ ...form, kind: e.target.value as NewItem['kind'] })}
          options={[
            { value: 'TASK', label: 'Tâche' },
            { value: 'DOCUMENT', label: 'Document à fournir' },
          ]}
        />
        {form.kind === 'TASK' && (
          <SelectField
            label="Confiée à"
            value={form.who}
            onChange={(e) => setForm({ ...form, who: e.target.value })}
            options={[...team.map((p) => ({ value: p.id, label: p.name })), { value: '', label: 'Le candidat' }]}
          />
        )}
        <TextField label="Pour le" type="date" value={form.dueOn} onChange={(e) => setForm({ ...form, dueOn: e.target.value })} />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <span className="detail-actions">
        <Button type="submit" loading={busy}>
          Ajouter
        </Button>
        <Button variant="quiet" disabled={busy} onClick={onCancel}>
          Annuler
        </Button>
      </span>
    </form>
  );
}
