import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { candidatesApi, fullName } from '../../api/candidates';
import { AddToPool } from '../../components/domain/AddToPool';
import { AvailableTag } from '../../components/domain/AvailableTag';
import { CandidateAvatar } from '../../components/domain/CandidateAvatar';
import { CandidateCareer, CandidateExtras, CandidateFacts } from '../../components/domain/CandidateSummary';
import { SkillBadges } from '../../components/domain/SkillBadges';
import { Button } from '../../components/ui/Button';
import { SelectField, TextField } from '../../components/ui/Field';
import { Pager } from '../../components/ui/Pager';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { TagInput } from '../../components/ui/TagInput';
import { openBlob } from '../../lib/csv';
import { toUiError } from '../../lib/errors';
import { AVAILABILITY, pluralize } from '../../lib/format';
import { nameKey, SKILL_LEVEL_TEXT, skillLabel } from '../../lib/skills';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { CandidateSkill, SkillLevel } from '../../types';

const PAGE_SIZE = 20;
/** Same limit as user-service. */
const MAX_SKILLS = 10;
const SKILLS_SHOWN = 4;

interface Filters {
  q: string;
  skills: string[];
  minLevel: SkillLevel | '';
  location: string;
}

/** FE-COMP-03 — CVthèque : candidats qui ont accepté d'être trouvés, filtrés par compétences, niveau et ville. */
export function TalentSearchPage() {
  useDocumentTitle('CVthèque');
  const [params, setParams] = useSearchParams();
  const filters: Filters = {
    q: params.get('q') ?? '',
    skills: (params.get('skills') ?? '').split(',').filter(Boolean),
    minLevel: (params.get('minLevel') ?? '') as SkillLevel | '',
    location: params.get('location') ?? '',
  };
  const page = Number(params.get('page') ?? 0);
  const selectedId = params.get('id');
  const filterKey = JSON.stringify(filters);
  const results = useAsync(() => candidatesApi.search({ ...filters, page, size: PAGE_SIZE }), [filterKey, page]);
  const hasFilters = Boolean(filters.q) || filters.skills.length > 0 || Boolean(filters.minLevel || filters.location);

  function search(next: Filters) {
    const p = new URLSearchParams();
    if (next.q.trim()) p.set('q', next.q.trim());
    if (next.skills.length) p.set('skills', next.skills.join(','));
    if (next.minLevel) p.set('minLevel', next.minLevel);
    if (next.location.trim()) p.set('location', next.location.trim());
    setParams(p);
  }

  function update(key: 'page' | 'id', value: string) {
    const p = new URLSearchParams(params);
    if (key === 'page') p.delete('id');
    p.set(key, value);
    setParams(p, { replace: key === 'id' });
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">CVthèque</h1>
          <p className="page-head__text">
            Des candidats qui ont accepté d’être trouvés par les recruteurs. Chaque profil ouvert est inscrit au journal d’audit.
          </p>
        </div>
        {results.data && (
          <p className="muted" aria-live="polite">
            {pluralize(results.data.totalElements, 'candidat')}
          </p>
        )}
      </header>

      <div className="stack">
        {/* The key resets the form when the URL changes (back, forward, cleared filters). */}
        <SearchForm key={filterKey} initial={filters} onSearch={search} />

        {results.error ? (
          <ErrorState error={results.error} onRetry={results.reload} />
        ) : !results.data ? (
          <div className="panel">
            <SkeletonRows rows={5} />
          </div>
        ) : results.data.content.length === 0 ? (
          <EmptyState
            title={hasFilters ? 'Aucun candidat ne correspond' : 'Aucun candidat dans la CVthèque'}
            action={
              hasFilters && (
                <Button variant="ghost" onClick={() => search({ q: '', skills: [], minLevel: '', location: '' })}>
                  Effacer les filtres
                </Button>
              )
            }
          >
            {hasFilters
              ? 'Décrivez le profil autrement, retirez une compétence ou baissez le niveau pour élargir la recherche.'
              : 'Les candidats apparaissent ici dès qu’ils rendent leur profil visible.'}
          </EmptyState>
        ) : (
          <div className="split" aria-busy={results.loading}>
            <div>
              <div className="panel panel--flush">
                <div className="table-wrap">
                  <table className="table table--interactive">
                    <thead>
                      <tr>
                        <th>Candidat·e</th>
                        <th>Compétences</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.data.content.map((c) => {
                        const name = `${c.firstName} ${c.lastName}`;
                        const wanted = (s: CandidateSkill) => filters.skills.some((name) => nameKey(name) === nameKey(s.name));
                        // The searched skills first: they are why the candidate is listed.
                        const skills = [...c.skills.filter(wanted), ...c.skills.filter((s) => !wanted(s))];
                        const availability = c.availability && AVAILABILITY[c.availability];
                        return (
                          <tr key={c.id} aria-selected={c.id === selectedId} onClick={() => update('id', c.id)}>
                            <td>
                              <span className="candidate-cell">
                                <CandidateAvatar candidate={{ ...c, deleted: false }} />
                                <span>
                                  <button
                                    type="button"
                                    className="text-link"
                                    aria-label={`Voir le profil de ${name}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      update('id', c.id);
                                    }}
                                  >
                                    {name}
                                  </button>
                                  {(c.headline || c.targetTitles.length > 0) && (
                                    <span className="candidate-cell__headline muted">{c.headline || c.targetTitles.join(', ')}</span>
                                  )}
                                  {c.match && <span className="candidate-cell__match">{c.match.reason}</span>}
                                  <span className="candidate-cell__headline muted">
                                    {c.location} {availability && <Tag tone={availability.tone}>{availability.label}</Tag>}
                                  </span>
                                </span>
                              </span>
                            </td>
                            <td>
                              <span className="tag-list">
                                {skills.slice(0, SKILLS_SHOWN).map((s) => (
                                  <Tag key={s.name}>{skillLabel(s)}</Tag>
                                ))}
                                {skills.length > SKILLS_SHOWN && <span className="muted">+{skills.length - SKILLS_SHOWN}</span>}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <Pager page={page} totalPages={results.data.totalPages} onPage={(p) => update('page', String(p))} />
            </div>
            {/* Nothing is opened by default: reading a profile is audited, so it stays a choice. */}
            {selectedId ? (
              <TalentDetail key={selectedId} candidateId={selectedId} />
            ) : (
              <aside className="panel sticky detail" aria-label="Détail du candidat">
                <p className="muted">Choisissez un candidat pour lire son profil et ses coordonnées.</p>
              </aside>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SearchForm({ initial, onSearch }: { initial: Filters; onSearch: (filters: Filters) => void }) {
  const [draft, setDraft] = useState(initial);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    onSearch(draft);
  }

  return (
    <form className="toolbar panel" role="search" aria-label="Rechercher des candidats" onSubmit={onSubmit}>
      <TextField
        label="Profil recherché"
        placeholder="Une personne qui a déjà géré la paie d’une PME"
        hint="Décrivez-le avec vos mots : les profils les plus proches viennent en premier."
        minLength={2}
        maxLength={300}
        value={draft.q}
        onChange={(e) => setDraft((d) => ({ ...d, q: e.target.value }))}
      />
      <TagInput
        label="Compétences"
        placeholder="Java, React"
        hint="Le candidat doit toutes les avoir."
        max={MAX_SKILLS}
        values={draft.skills}
        onChange={(skills) => setDraft((d) => ({ ...d, skills }))}
      />
      <SelectField
        label="Niveau minimum"
        placeholder="Tous"
        value={draft.minLevel}
        onChange={(e) => setDraft((d) => ({ ...d, minLevel: e.target.value as SkillLevel | '' }))}
        options={Object.entries(SKILL_LEVEL_TEXT).map(([value, label]) => ({ value, label }))}
      />
      <TextField
        label="Ville"
        placeholder="Tunis, Sfax…"
        maxLength={100}
        value={draft.location}
        onChange={(e) => setDraft((d) => ({ ...d, location: e.target.value }))}
      />
      <Button type="submit">Rechercher</Button>
    </form>
  );
}

function TalentDetail({ candidateId }: { candidateId: string }) {
  const profile = useAsync(() => candidatesApi.getCandidate(candidateId), [candidateId]);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const candidate = profile.data;

  async function openCv() {
    setOpening(true);
    setError(null);
    try {
      openBlob(await candidatesApi.downloadCv(candidateId));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setOpening(false);
    }
  }

  return (
    <aside className="panel sticky detail" aria-label="Détail du candidat" aria-busy={profile.loading}>
      {profile.error ? (
        <ErrorState error={profile.error} onRetry={profile.reload} />
      ) : !candidate ? (
        <SkeletonRows rows={4} />
      ) : candidate.deleted ? (
        <Alert tone="neutral" title="Compte supprimé">
          Ce candidat a exercé son droit à l’oubli. Ses données personnelles ne sont plus disponibles.
        </Alert>
      ) : (
        <>
          <div className="panel__head">
            <div className="candidate-cell">
              <CandidateAvatar candidate={candidate} size="lg" />
              <div>
                <h2 className="panel__title">{fullName(candidate)}</h2>
                {candidate.headline && <p className="panel__sub">{candidate.headline}</p>}
                <AvailableTag candidate={candidate} />
              </div>
            </div>
          </div>
          {candidate.about && <p className="detail__about">{candidate.about}</p>}
          <CandidateFacts candidate={candidate} />
          <CandidateCareer candidate={candidate} />
          <SkillBadges candidateId={candidateId} />
          <CandidateExtras candidate={candidate} />
          <div className="detail-actions">
            {candidate.cvUrl && (
              <Button variant="ghost" loading={opening} onClick={openCv}>
                Voir le CV
              </Button>
            )}
            {!candidate.anonymous && <AddToPool candidateId={candidateId} name={fullName(candidate)} />}
          </div>
          {error && <Alert tone="error">{error}</Alert>}
        </>
      )}
    </aside>
  );
}
