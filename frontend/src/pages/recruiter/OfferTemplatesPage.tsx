import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { isOwner } from '../../api/companies';
import { offersApi } from '../../api/offers';
import { useAuth } from '../../auth/context';
import { NoCompany } from '../../components/domain/NoCompany';
import { Button } from '../../components/ui/Button';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { Alert, ErrorState, PageSkeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { DEFAULT_LETTER, dueLabel, FIELDS_HINT, LETTER_MAX } from '../../lib/offers';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { useMyCompany, useTeam } from '../../lib/useCompany';
import type { ChecklistItem, OfferTemplate } from '../../types';

/** FE-OFFER-01, FE-OFFER-03 — modèles de lettres et liste d'arrivée de l'entreprise. */
export function OfferTemplatesPage() {
  useDocumentTitle('Modèles de propositions');
  const { account } = useAuth();
  const company = useMyCompany();
  const team = useTeam(company.data?.members);
  const page = useAsync(async () => {
    const [templates, checklist] = await Promise.all([offersApi.templates(), offersApi.checklist()]);
    return { templates, checklist };
  }, []);

  if (!company.loading && !company.error && !company.data) {
    return (
      <div className="page page--doc">
        <NoCompany />
      </div>
    );
  }
  const error = company.error ?? page.error;
  if (error) {
    return (
      <div className="page page--doc">
        <ErrorState error={error} onRetry={company.error ? company.reload : page.reload} />
      </div>
    );
  }
  if (!page.data || !company.data || !team.data) return <PageSkeleton />;

  return (
    <div className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/recruiter/offers">Propositions d’embauche</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Modèles et liste d’arrivée</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Modèles et liste d’arrivée</h1>
          <p className="page-head__text">Partagés avec votre équipe pour chaque nouvelle proposition.</p>
        </div>
      </header>
      <div className="stack stack--lg">
        <Templates templates={page.data.templates} onChange={(templates) => page.setData((d) => ({ ...d!, templates }))} />
        <Checklist initial={page.data.checklist} team={team.data} readOnly={!isOwner(company.data, account?.id)} />
      </div>
    </div>
  );
}

const EMPTY = { id: undefined as string | undefined, name: '', content: DEFAULT_LETTER };

function Templates({ templates, onChange }: { templates: OfferTemplate[]; onChange: (templates: OfferTemplate[]) => void }) {
  const notify = useToast();
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form?.name.trim() || !form.content.trim()) return setError('Donnez un nom et un texte au modèle.');
    setBusy('save');
    setError(null);
    try {
      const saved = await offersApi.saveTemplate(form);
      onChange([...templates.filter((t) => t.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
      setForm(null);
      notify('Modèle enregistré.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove({ id, name }: OfferTemplate) {
    if (!window.confirm(`Supprimer le modèle « ${name} » ?`)) return;
    setBusy(id);
    setError(null);
    try {
      await offersApi.removeTemplate(id);
      onChange(templates.filter((t) => t.id !== id));
      if (form?.id === id) setForm(null);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel stack" aria-labelledby="letters-title">
      <h2 className="panel__title" id="letters-title">
        Lettres
      </h2>
      {templates.length === 0 && <p className="muted">Aucun modèle. Partez de la lettre proposée et adaptez-la.</p>}
      <ul className="member-list">
        {templates.map((t) => (
          <li key={t.id} className="member">
            <span className="member__who">
              <span className="cell-strong">{t.name}</span>
              <span className="muted">{t.content.length > 90 ? `${t.content.slice(0, 90)}…` : t.content}</span>
            </span>
            <span className="detail-actions">
              <Button variant="quiet" disabled={busy !== null} onClick={() => setForm({ id: t.id, name: t.name, content: t.content })} aria-label={`Modifier ${t.name}`}>
                Modifier
              </Button>
              <Button variant="quiet" loading={busy === t.id} disabled={busy !== null} onClick={() => remove(t)} aria-label={`Supprimer ${t.name}`}>
                Supprimer
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {form ? (
        <form className="form" onSubmit={save} noValidate aria-label={form.id ? 'Modifier le modèle' : 'Nouveau modèle'}>
          <TextField label="Nom" maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <TextAreaField label="Texte" rows={14} maxLength={LETTER_MAX} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} hint={FIELDS_HINT} />
          <div className="detail-actions">
            <Button type="submit" loading={busy === 'save'}>
              Enregistrer
            </Button>
            <Button variant="ghost" onClick={() => setForm(null)}>
              Annuler
            </Button>
          </div>
        </form>
      ) : (
        <span>
          <Button variant="ghost" onClick={() => setForm(EMPTY)}>
            Nouveau modèle
          </Button>
        </span>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </section>
  );
}

const CANDIDATE = 'candidate';

function Checklist({ initial, team, readOnly }: { initial: ChecklistItem[]; team: { id: string; name: string }[]; readOnly: boolean }) {
  const notify = useToast();
  const [items, setItems] = useState(() => initial.map((item, key) => ({ ...item, key })));
  const [nextKey, setNextKey] = useState(initial.length);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: number, patch: Partial<ChecklistItem>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (items.some((i) => !i.title.trim())) return setError('Donnez un titre à chaque élément.');
    if (items.some((i) => !Number.isInteger(i.dueDays) || i.dueDays < -90 || i.dueDays > 180)) {
      return setError('Une échéance va de 90 jours avant à 180 jours après le premier jour.');
    }
    setBusy(true);
    setError(null);
    try {
      await offersApi.saveChecklist(items.map(({ key: _key, ...item }) => ({ ...item, title: item.title.trim() })));
      notify('Liste d’arrivée enregistrée.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  const add = (kind: ChecklistItem['kind']) => {
    setItems((list) => [...list, { key: nextKey, kind, title: '', description: null, forCandidate: kind === 'DOCUMENT', assigneeId: null, dueDays: kind === 'DOCUMENT' ? -7 : 0 }]);
    setNextKey((n) => n + 1);
  };

  return (
    <section className="panel" aria-labelledby="checklist-title">
      <h2 className="panel__title" id="checklist-title">
        Liste d’arrivée
      </h2>
      <p className="panel__sub">Créée pour chaque candidat dès sa signature. Les arrivées déjà en cours ne changent pas.</p>
      {readOnly && <Alert tone="info">Seul un propriétaire de l’entreprise peut changer cette liste.</Alert>}
      <form onSubmit={save} noValidate>
        <fieldset className="fieldset stack" disabled={readOnly || busy}>
          <ul className="arrival">
            {items.map((item, i) => (
              <li key={item.key} className="checklist__item" aria-label={`Élément ${i + 1}`}>
                <TextField
                  label={item.kind === 'DOCUMENT' ? 'Document à fournir' : 'Tâche'}
                  maxLength={150}
                  value={item.title}
                  onChange={(e) => set(item.key, { title: e.target.value })}
                />
                <TextField label="Précisions" maxLength={1000} value={item.description ?? ''} onChange={(e) => set(item.key, { description: e.target.value || null })} />
                {item.kind === 'TASK' && (
                  <SelectField
                    label="Confiée à"
                    value={item.forCandidate ? CANDIDATE : (item.assigneeId ?? '')}
                    onChange={(e) => set(item.key, { forCandidate: e.target.value === CANDIDATE, assigneeId: e.target.value === CANDIDATE ? null : e.target.value || null })}
                    options={[
                      { value: '', label: 'L’auteur de la proposition' },
                      ...team.map((p) => ({ value: p.id, label: p.name })),
                      { value: CANDIDATE, label: 'Le candidat' },
                    ]}
                  />
                )}
                <TextField
                  label="Jours après l’arrivée"
                  type="number"
                  min={-90}
                  max={180}
                  value={Number.isNaN(item.dueDays) ? '' : item.dueDays}
                  onChange={(e) => set(item.key, { dueDays: e.target.valueAsNumber })}
                  hint={Number.isNaN(item.dueDays) ? 'Négatif avant l’arrivée' : dueLabel(item.dueDays)}
                />
                {!readOnly && (
                  <Button variant="quiet" aria-label={`Retirer l’élément ${i + 1}`} onClick={() => setItems((list) => list.filter((x) => x.key !== item.key))}>
                    Retirer
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {error && <Alert tone="error">{error}</Alert>}
          {!readOnly && (
            <div className="detail-actions">
              <Button type="submit" loading={busy}>
                Enregistrer la liste
              </Button>
              <Button variant="ghost" disabled={items.length >= 40} onClick={() => add('DOCUMENT')}>
                Ajouter un document
              </Button>
              <Button variant="ghost" disabled={items.length >= 40} onClick={() => add('TASK')}>
                Ajouter une tâche
              </Button>
            </div>
          )}
        </fieldset>
      </form>
    </section>
  );
}
