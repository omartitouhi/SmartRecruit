import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { jobsApi } from '../../api/jobs';
import { talentPoolApi, type Talent, type TalentList } from '../../api/talents';
import { CandidateAvatar } from '../../components/domain/CandidateAvatar';
import { InviteButton } from '../../components/domain/InviteButton';
import { Button, ButtonLink } from '../../components/ui/Button';
import { SelectField, TextField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { TagInput } from '../../components/ui/TagInput';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { formatDateShort, pluralize } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

/** FE-COMP-07 — Vivier : listes de candidats partagées par l'équipe, à filtrer par tag et à inviter. */
export function TalentPoolPage() {
  useDocumentTitle('Vivier');
  const notify = useToast();
  const [params, setParams] = useSearchParams();
  const lists = useAsync(() => talentPoolApi.lists(), []);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const selected = lists.data?.find((l) => l.id === params.get('list')) ?? lists.data?.[0];

  async function create(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Donnez un nom à la liste.');
      return;
    }
    setCreating(true);
    try {
      const list = await talentPoolApi.create(name);
      lists.setData((all) => [...(all ?? []), list]);
      setParams({ list: list.id });
      setName('');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setCreating(false);
    }
  }

  async function rename(list: TalentList) {
    const next = window.prompt('Nom de la liste', list.name)?.trim().slice(0, 80);
    if (!next || next === list.name) return;
    try {
      await talentPoolApi.rename(list.id, next);
      lists.setData((all) => (all ?? []).map((l) => (l.id === list.id ? { ...l, name: next } : l)));
    } catch (err) {
      setError(toUiError(err).message);
    }
  }

  async function remove(list: TalentList) {
    if (!window.confirm(`Supprimer la liste « ${list.name} » ? Les profils restent dans la CVthèque.`)) return;
    try {
      await talentPoolApi.remove(list.id);
      lists.setData((all) => (all ?? []).filter((l) => l.id !== list.id));
      setParams({});
      notify(`Liste « ${list.name} » supprimée.`);
    } catch (err) {
      setError(toUiError(err).message);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Vivier</h1>
          <p className="page-head__text">
            Vos listes de candidats à recontacter, partagées avec l’équipe. Un candidat qui masque son profil en sort aussitôt.
          </p>
        </div>
        <ButtonLink to="/recruiter/talents" variant="ghost">
          Chercher dans la CVthèque
        </ButtonLink>
      </header>

      <div className="stack">
        <form className="toolbar panel" onSubmit={create} noValidate aria-label="Nouvelle liste">
          <TextField label="Nouvelle liste" placeholder="Développeurs Java" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" loading={creating}>
            Créer la liste
          </Button>
        </form>
        {error && <Alert tone="error">{error}</Alert>}

        {lists.error ? (
          <ErrorState error={lists.error} onRetry={lists.reload} />
        ) : !lists.data ? (
          <div className="panel">
            <SkeletonRows rows={4} />
          </div>
        ) : !selected ? (
          <EmptyState title="Aucune liste pour l’instant">
            Créez une liste, puis ajoutez-y des candidats depuis la CVthèque avec « Ajouter au vivier ».
          </EmptyState>
        ) : (
          <>
            <div className="ranking-bar">
              <div className="segmented" role="group" aria-label="Listes du vivier">
                {lists.data.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    className="segmented__item"
                    aria-pressed={l.id === selected.id}
                    onClick={() => setParams({ list: l.id })}
                  >
                    <span translate="no">{l.name}</span>
                    <span className="segmented__count">{l.candidates}</span>
                  </button>
                ))}
              </div>
              <div className="detail-actions">
                {selected.candidates > 0 && (
                  <ButtonLink to={`/recruiter/campaigns?list=${selected.id}`} variant="ghost">
                    Écrire à la liste
                  </ButtonLink>
                )}
                <Button variant="quiet" onClick={() => rename(selected)}>
                  Renommer
                </Button>
                <Button variant="quiet" onClick={() => remove(selected)}>
                  Supprimer la liste
                </Button>
              </div>
            </div>
            <ListContent
              key={selected.id}
              list={selected}
              onCount={(candidates) => lists.setData((all) => (all ?? []).map((l) => (l.id === selected.id ? { ...l, candidates } : l)))}
            />
          </>
        )}
      </div>
    </div>
  );
}

function ListContent({ list, onCount }: { list: TalentList; onCount: (candidates: number) => void }) {
  const notify = useToast();
  const talents = useAsync(() => talentPoolApi.candidates(list.id), [list.id]);
  const jobs = useAsync(() => jobsApi.search({ companyId: 'me', size: 50 }), []);
  const [tag, setTag] = useState('');
  const [jobId, setJobId] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (talents.error) return <ErrorState error={talents.error} onRetry={talents.reload} />;
  if (!talents.data) {
    return (
      <div className="panel">
        <SkeletonRows rows={4} />
      </div>
    );
  }
  if (!talents.data.length) {
    return (
      <EmptyState title="Cette liste est vide" action={<ButtonLink to="/recruiter/talents">Ouvrir la CVthèque</ButtonLink>}>
        Ouvrez un profil de la CVthèque, puis cliquez sur « Ajouter au vivier ».
      </EmptyState>
    );
  }

  const all = talents.data;
  const tags = [...new Set(all.flatMap((t) => t.tags))].sort((a, b) => a.localeCompare(b));
  // The last candidate with the tag may have just left the list.
  const filter = tags.includes(tag) ? tag : '';
  const shown = filter ? all.filter((t) => t.tags.includes(filter)) : all;
  const open = (jobs.data?.content ?? []).filter((j) => j.status === 'PUBLISHED');

  async function remove(talent: Talent, name: string) {
    setError(null);
    try {
      await talentPoolApi.removeCandidate(list.id, talent.candidate.id);
      const left = all.filter((t) => t !== talent);
      talents.setData(() => left);
      onCount(left.length);
      notify(`${name} n’est plus dans la liste « ${list.name} ».`);
    } catch (err) {
      setError(toUiError(err).message);
    }
  }

  async function saveTags(talent: Talent, next: string[]) {
    setError(null);
    try {
      await talentPoolApi.put(list.id, talent.candidate.id, next);
      talents.setData((current) => (current ?? []).map((t) => (t.candidate.id === talent.candidate.id ? { ...t, tags: next } : t)));
      return true;
    } catch (err) {
      setError(toUiError(err).message);
      return false;
    }
  }

  return (
    <>
      <div className="toolbar panel">
        <SelectField
          label="Tag"
          placeholder="Tous"
          value={filter}
          onChange={(e) => setTag(e.target.value)}
          options={tags.map((value) => ({ value, label: value }))}
        />
        <SelectField
          label="Inviter à postuler à"
          placeholder={open.length ? 'Choisir une offre' : 'Aucune offre publiée'}
          value={jobId}
          onChange={(e) => setJobId(e.target.value)}
          options={open.map((j) => ({ value: j.id, label: j.title }))}
        />
        <p className="muted" aria-live="polite">
          {pluralize(shown.length, 'candidat')}
        </p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="panel panel--flush">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Candidat·e</th>
                <th>Tags</th>
                <th>Ajouté le</th>
                <th>
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((talent) => {
                const { candidate } = talent;
                const name = `${candidate.firstName} ${candidate.lastName}`;
                return (
                  <tr key={candidate.id}>
                    <td>
                      <span className="candidate-cell">
                        <CandidateAvatar candidate={{ ...candidate, deleted: false }} />
                        <span>
                          <Link className="text-link" to={`/recruiter/talents?id=${candidate.id}`} aria-label={`Voir le profil de ${name}`}>
                            {name}
                          </Link>
                          <span className="candidate-cell__headline muted">{candidate.headline ?? candidate.location}</span>
                        </span>
                      </span>
                    </td>
                    <td>
                      <EditableTags talent={talent} name={name} suggestions={tags} onSave={(next) => saveTags(talent, next)} />
                    </td>
                    <td className="muted nowrap">{formatDateShort(talent.addedAt)}</td>
                    <td className="row-actions">
                      {jobId && <InviteButton key={jobId} jobId={jobId} candidateId={candidate.id} name={name} />}
                      <Button variant="quiet" aria-label={`Retirer ${name} de la liste`} onClick={() => remove(talent, name)}>
                        Retirer
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function EditableTags({ talent, name, suggestions, onSave }: {
  talent: Talent;
  name: string;
  suggestions: string[];
  onSave: (tags: string[]) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);

  if (!draft) {
    return (
      <span className="tag-list" translate="no">
        {talent.tags.map((t) => (
          <Tag key={t}>{t}</Tag>
        ))}
        <Button variant="quiet" aria-label={`Modifier les tags de ${name}`} onClick={() => setDraft(talent.tags)}>
          <span translate="yes">Modifier</span>
        </Button>
      </span>
    );
  }
  return (
    <div className="stack">
      <TagInput label={`Tags de ${name}`} max={10} values={draft} onChange={setDraft} suggestions={suggestions} />
      <div className="detail-actions">
        <Button
          loading={saving}
          onClick={async () => {
            setSaving(true);
            const saved = await onSave(draft);
            setSaving(false);
            if (saved) setDraft(null);
          }}
        >
          Enregistrer
        </Button>
        <Button variant="ghost" disabled={saving} onClick={() => setDraft(null)}>
          Annuler
        </Button>
      </div>
    </div>
  );
}
