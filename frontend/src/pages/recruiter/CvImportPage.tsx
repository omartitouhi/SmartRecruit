import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CV_TYPES } from '../../api/candidates';
import { cvImportsApi, type ImportedContact, type ImportedProfile, type ImportOutcome } from '../../api/cvImports';
import { jobsApi } from '../../api/jobs';
import { Button } from '../../components/ui/Button';
import { SelectField, TextField } from '../../components/ui/Field';
import { ScoreChip } from '../../components/ui/ScoreBreakdown';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { translate } from '../../i18n/translate';
import { withSource } from '../../lib/applicationSource';
import { toUiError } from '../../lib/errors';
import { formatDateShort, pluralize } from '../../lib/format';
import { nameKey } from '../../lib/skills';
import { useAction } from '../../lib/useAction';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { Job } from '../../types';

const SKILLS_SHOWN = 5;
/** Un dossier contient d'autres fichiers, et tous les systèmes ne donnent pas le type d'un .docx. */
const TYPE_OF: Record<string, string> = { pdf: CV_TYPES[0], docx: CV_TYPES[1], png: CV_TYPES[2], jpg: CV_TYPES[3], jpeg: CV_TYPES[3] };

const typeOf = (file: File) => TYPE_OF[file.name.split('.').pop()?.toLowerCase() ?? ''];

interface Progress {
  total: number;
  done: number;
  counts: Record<ImportOutcome, number>;
  /** Fichiers qui ne sont pas des CV lisibles. */
  skipped: number;
  failures: { name: string; reason: string }[];
}

/** FE-IMPORT-01 — Import de CV : un dossier de CV devient des profils, sans doublon, à classer pour une offre. */
export function CvImportPage() {
  useDocumentTitle('Import de CV');
  const [jobId, setJobId] = useState('');
  const jobs = useAsync(() => jobsApi.search({ companyId: 'me', size: 50 }), []);
  const profiles = useAsync(() => cvImportsApi.list(jobId || undefined), [jobId]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [running, setRunning] = useState(false);
  const stopped = useRef(false);
  const offers = (jobs.data?.content ?? []).filter((j) => j.status !== 'DRAFT');

  useEffect(
    () => () => {
      stopped.current = true;
    },
    [],
  );

  async function upload(files: File[]) {
    if (!files.length || running) return;
    const readable = files.filter(typeOf);
    let state: Progress = { total: readable.length, done: 0, counts: { CREATED: 0, UPDATED: 0, DUPLICATE: 0 }, skipped: files.length - readable.length, failures: [] };
    stopped.current = false;
    setRunning(true);
    setProgress(state);
    // One at a time: each CV may take several seconds of AI.
    for (const file of readable) {
      if (stopped.current) break;
      try {
        const { outcome } = await cvImportsApi.upload(new File([file], file.name, { type: typeOf(file) }));
        state = { ...state, counts: { ...state.counts, [outcome]: state.counts[outcome] + 1 } };
      } catch (err) {
        state = { ...state, failures: [...state.failures, { name: file.name, reason: toUiError(err).message }] };
      }
      state = { ...state, done: state.done + 1 };
      setProgress(state);
    }
    setRunning(false);
    profiles.reload();
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Import de CV</h1>
          <p className="page-head__text">
            Déposez les CV reçus par e-mail ou en salon : chacun devient un profil, visible de votre équipe seulement et effacé au bout de deux ans.
          </p>
        </div>
      </header>
      <div className="stack">
        <DropPanel running={running} progress={progress} onFiles={upload} onStop={() => (stopped.current = true)} />
        {profiles.error ? (
          <ErrorState error={profiles.error} onRetry={profiles.reload} />
        ) : !profiles.data ? (
          <div className="panel">
            <SkeletonRows rows={4} />
          </div>
        ) : profiles.data.length ? (
          <Profiles
            profiles={profiles.data}
            offers={offers}
            job={offers.find((j) => j.id === jobId)}
            onJob={setJobId}
            onChange={(update) => profiles.setData((all) => update(all ?? []))}
          />
        ) : (
          !running && <EmptyState title="Aucun CV importé">Les profils apparaîtront ici, prêts à être classés pour une de vos offres.</EmptyState>
        )}
      </div>
    </div>
  );
}

function DropPanel({ running, progress, onFiles, onStop }: { running: boolean; progress: Progress | null; onFiles: (files: File[]) => void; onStop: () => void }) {
  const [dragging, setDragging] = useState(false);
  const folder = useRef<HTMLInputElement>(null);
  const picked = (input: HTMLInputElement) => {
    onFiles([...(input.files ?? [])]);
    input.value = '';
  };

  return (
    <section className="panel" aria-label="Ajouter des CV">
      <label
        className="dropzone"
        data-dragging={dragging}
        data-disabled={running}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          onFiles([...e.dataTransfer.files]);
        }}
      >
        <input type="file" multiple accept={`${CV_TYPES.join(',')},.docx`} className="visually-hidden" disabled={running} onChange={(e) => picked(e.target)} />
        <span className="dropzone__title">{running ? 'Lecture des CV…' : 'Choisir des CV'}</span>
        <span className="muted">Glissez les fichiers ici ou cliquez. PDF, Word, PNG ou JPG, 5 Mo chacun.</span>
      </label>
      <div className="detail-actions import-actions">
        <input
          ref={(node) => {
            folder.current = node;
            node?.setAttribute('webkitdirectory', '');
          }}
          type="file"
          multiple
          hidden
          aria-label="Dossier de CV"
          onChange={(e) => picked(e.target)}
        />
        {running ? (
          <Button variant="ghost" onClick={onStop}>
            Arrêter l’import
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => folder.current?.click()}>
            Choisir un dossier
          </Button>
        )}
        <p className="muted">N’importez que les CV de personnes d’accord pour que vous les gardiez.</p>
      </div>
      {progress && (
        <div className="import-progress" role="status">
          {progress.total > 0 && <progress className="upload__bar" max={progress.total} value={progress.done} aria-label="Import des CV" />}
          <p className="cell-strong">{`${progress.done} CV traités sur ${progress.total}`}</p>
          <p className="tag-list">
            {progress.counts.CREATED > 0 && <Tag tone="green">{`Nouveaux profils : ${progress.counts.CREATED}`}</Tag>}
            {progress.counts.UPDATED > 0 && <Tag tone="blue">{`Profils mis à jour : ${progress.counts.UPDATED}`}</Tag>}
            {progress.counts.DUPLICATE > 0 && <Tag>{`Déjà importés : ${progress.counts.DUPLICATE}`}</Tag>}
            {progress.skipped > 0 && <Tag>{`Fichiers d’un autre format : ${progress.skipped}`}</Tag>}
          </p>
          {progress.failures.length > 0 && (
            <details className="import-failures">
              <summary>{`Fichiers non importés : ${progress.failures.length}`}</summary>
              <ul>
                {progress.failures.map((f, i) => (
                  <li key={`${f.name}-${i}`}>
                    <span className="cell-strong" translate="no">
                      {f.name}
                    </span>{' '}
                    <span className="muted">{f.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

/** Le recruteur envoie lui-même le message, depuis sa messagerie. */
function mailTo(profile: ImportedProfile, job?: Job) {
  const link = job?.status === 'PUBLISHED' ? `${window.location.origin}${withSource(`/jobs/${job.id}`, 'invitation')}` : null;
  const body = [
    translate(`Bonjour ${profile.fullName},`),
    '',
    link 
      ? translate(`Votre profil nous semble correspondre à notre offre « ${job!.title} ». Vous pouvez la lire et postuler ici : ${link}`)
      : translate('Votre profil a retenu notre attention. Seriez-vous disponible pour en parler ?'),
    '',
    translate('Bien cordialement'),
  ].join('\n');
  return `mailto:${encodeURIComponent(profile.email!)}?subject=${encodeURIComponent(job ? job.title : translate('Votre candidature'))}&body=${encodeURIComponent(body)}`;
}

function Profiles({ profiles, offers, job, onJob, onChange }: {
  profiles: ImportedProfile[];
  offers: Job[];
  job?: Job;
  onJob: (id: string) => void;
  onChange: (update: (all: ImportedProfile[]) => ImportedProfile[]) => void;
}) {
  const notify = useToast();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const words = nameKey(search).split(/\s+/).filter(Boolean);
  const shown = profiles.filter((p) => {
    const text = nameKey(`${p.fullName} ${p.headline ?? ''} ${p.cv.skills.join(' ')}`);
    return words.every((w) => text.includes(w));
  });

  async function remove(profile: ImportedProfile) {
    if (!window.confirm(`Supprimer le profil de ${profile.fullName} ?`)) return;
    setError(null);
    try {
      await cvImportsApi.remove(profile.id);
      onChange((all) => all.filter((p) => p.id !== profile.id));
      notify('Profil supprimé.');
    } catch (err) {
      setError(toUiError(err).message);
    }
  }

  return (
    <>
      <div className="toolbar panel">
        <SelectField label="Classer pour l’offre" placeholder="Aucune, les plus récents d’abord" value={job?.id ?? ''} onChange={(e) => onJob(e.target.value)} options={offers.map((j) => ({ value: j.id, label: j.title }))} />
        <TextField label="Nom, poste ou compétence" value={search} onChange={(e) => setSearch(e.target.value)} />
        <p className="muted" aria-live="polite">
          {pluralize(shown.length, 'profil')}
        </p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {!shown.length ? (
        <EmptyState
          title="Aucun profil ne correspond"
          action={
            <Button variant="ghost" onClick={() => setSearch('')}>
              Effacer la recherche
            </Button>
          }
        />
      ) : (
        <div className="panel panel--flush">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Profil</th>
                  {job && <th>Score</th>}
                  <th>{job ? 'Compétences de l’offre' : 'Compétences'}</th>
                  <th>Importé le</th>
                  <th>
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) =>
                  editing === p.id ? (
                    <tr key={p.id}>
                      <td colSpan={job ? 5 : 4}>
                        <ContactForm
                          profile={p}
                          onCancel={() => setEditing(null)}
                          onSaved={(contact) => {
                            onChange((all) => all.map((o) => (o.id === p.id ? { ...o, ...contact } : o)));
                            setEditing(null);
                          }}
                        />
                      </td>
                    </tr>
                  ) : (
                    <tr key={p.id}>
                      <td>
                        <span className="import-person">
                          <span className="cell-strong" translate="no">
                            {p.fullName}
                          </span>
                          {p.sameName && <Tag tone="yellow">Même nom qu’un autre CV</Tag>}
                          {p.headline && <span className="muted">{p.headline}</span>}
                          <span className="muted" translate="no">
                            {[p.email, p.phone].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                      </td>
                      {job && (
                        <td>
                          <ScoreChip score={p.score} />
                        </td>
                      )}
                      <td>
                        <Skills profile={p} ranked={Boolean(job)} />
                      </td>
                      <td className="muted nowrap">{formatDateShort(p.importedAt)}</td>
                      <td className="row-actions">
                        {p.email && (
                          <a className="btn btn--ghost" href={mailTo(p, job)} aria-label={`Écrire à ${p.fullName}`}>
                            Écrire
                          </a>
                        )}
                        <Button variant="quiet" aria-label={`Modifier les coordonnées de ${p.fullName}`} onClick={() => setEditing(p.id)}>
                          Modifier
                        </Button>
                        <Button variant="quiet" aria-label={`Supprimer le profil de ${p.fullName}`} onClick={() => remove(p)}>
                          Supprimer
                        </Button>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

function Skills({ profile, ranked }: { profile: ImportedProfile; ranked: boolean }) {
  if (ranked) {
    return (
      <span className="import-person">
        {profile.matchedSkills.length > 0 && (
          <span className="tag-list" translate="no">
            {profile.matchedSkills.map((s) => (
              <Tag key={s} tone="green">
                {s}
              </Tag>
            ))}
          </span>
        )}
        {profile.missingSkills.length > 0 && <span className="muted">{`Manque : ${profile.missingSkills.join(', ')}`}</span>}
      </span>
    );
  }
  const more = profile.cv.skills.length - SKILLS_SHOWN;
  return (
    <span className="tag-list" translate="no">
      {profile.cv.skills.slice(0, SKILLS_SHOWN).map((s) => (
        <Tag key={s}>{s}</Tag>
      ))}
      {more > 0 && <span className="muted">+{more}</span>}
    </span>
  );
}

function ContactForm({ profile, onSaved, onCancel }: { profile: ImportedProfile; onSaved: (contact: ImportedContact) => void; onCancel: () => void }) {
  const [form, setForm] = useState({ fullName: profile.fullName, email: profile.email ?? '', phone: profile.phone ?? '' });
  const { busy, error, setError, run } = useAction();
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }) });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.fullName.trim()) {
      setError('Indiquez le nom de la personne.');
      return;
    }
    const contact = { fullName: form.fullName.trim(), email: form.email.trim() || null, phone: form.phone.trim() || null };
    void run('save', async () => {
      await cvImportsApi.correct(profile.id, contact);
      onSaved(contact);
    });
  }

  return (
    <form className="import-form" onSubmit={submit} noValidate>
      <TextField label="Nom" maxLength={150} {...field('fullName')} />
      <TextField label="E-mail" type="email" maxLength={254} {...field('email')} />
      <TextField label="Téléphone" type="tel" maxLength={40} {...field('phone')} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={busy === 'save'}>
          Enregistrer
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
