import { useState, type FormEvent } from 'react';
import { talentPoolApi } from '../../api/talents';
import { toUiError } from '../../lib/errors';
import { useAsync } from '../../lib/useAsync';
import { Button } from '../ui/Button';
import { SelectField, TextField } from '../ui/Field';
import { Alert } from '../ui/States';
import { TagInput } from '../ui/TagInput';
import { useToast } from '../ui/toast';

const NEW_LIST = 'new';
const MAX_TAGS = 10;

/** FE-COMP-07 : range un candidat dans une liste du vivier, existante ou nouvelle, avec des tags. */
export function AddToPool({ candidateId, name }: { candidateId: string; name: string }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button variant="ghost" onClick={() => setOpen(true)}>
        Ajouter au vivier
      </Button>
    );
  }
  return <PoolForm candidateId={candidateId} name={name} onClose={() => setOpen(false)} />;
}

function PoolForm({ candidateId, name, onClose }: { candidateId: string; name: string; onClose: () => void }) {
  const notify = useToast();
  const lists = useAsync(() => talentPoolApi.lists(), []);
  const [chosen, setChosen] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const listId = chosen ?? lists.data?.[0]?.id ?? NEW_LIST;
  const list = lists.data?.find((l) => l.id === listId);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!list && !newName.trim()) {
      setError('Donnez un nom à la nouvelle liste.');
      return;
    }
    setSaving(true);
    try {
      let target = list;
      if (!target) {
        target = await talentPoolApi.create(newName);
        // If the next call fails, a second try must not create the list twice.
        const created = target;
        lists.setData((all) => [...(all ?? []), created]);
        setChosen(created.id);
      }
      await talentPoolApi.put(target.id, candidateId, tags);
      notify(`${name} est dans la liste « ${target.name} ».`);
      onClose();
    } catch (err) {
      setError(toUiError(err).message);
      setSaving(false);
    }
  }

  if (lists.error) return <Alert tone="error">{lists.error.message}</Alert>;
  return (
    <form className="form" onSubmit={save} noValidate aria-label="Ajouter au vivier" aria-busy={lists.loading}>
      {Boolean(lists.data?.length) && (
        <SelectField
          label="Liste"
          value={listId}
          onChange={(e) => setChosen(e.target.value)}
          options={[...lists.data!.map((l) => ({ value: l.id, label: l.name })), { value: NEW_LIST, label: 'Nouvelle liste…' }]}
        />
      )}
      {!list && <TextField label="Nom de la nouvelle liste" maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} />}
      <TagInput label="Tags" placeholder="senior, à rappeler" max={MAX_TAGS} values={tags} onChange={setTags} suggestions={list?.tags} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={saving} disabled={!lists.data}>
          Ajouter
        </Button>
        <Button variant="ghost" disabled={saving} onClick={onClose}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
