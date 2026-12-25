import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { isOwner } from '../../api/companies';
import { jobsApi } from '../../api/jobs';
import { pipelinesApi } from '../../api/pipelines';
import { recruiterName, recruitersApi } from '../../api/recruiters';
import { useAuth } from '../../auth/context';
import { NoCompany } from '../../components/domain/NoCompany';
import { StagesEditor, type Member } from '../../components/domain/StagesEditor';
import { TemplatePicker } from '../../components/domain/TemplatePicker';
import { Button } from '../../components/ui/Button';
import { SelectField, TextAreaField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { STATUS_MESSAGE_MAX } from '../../lib/interview';
import { fromAnnounced, inOrder, stageErrors, toDraft, toRequest, TRIGGERS } from '../../lib/pipeline';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { useMyCompany } from '../../lib/useCompany';
import type { Job, Pipeline, PipelineTrigger } from '../../types';

const KEEP_VARIABLES = { prenom: '{prenom}', offre: '{offre}' };

/** BE-PIPE-01 : les étapes de recrutement d'une offre, ou celles par défaut de l'entreprise sans `jobId`. */
export function PipelinePage() {
  useDocumentTitle('Étapes de recrutement');
  const { jobId } = useParams();
  const { account } = useAuth();
  const company = useMyCompany();
  const members = company.data?.members.join(',') ?? '';
  const loaded = useAsync(async () => {
    if (!members) return null;
    const [job, pipeline, people] = await Promise.all([
      jobId ? jobsApi.get(jobId) : null,
      jobId ? pipelinesApi.forJob(jobId) : pipelinesApi.companyDefault(),
      Promise.all(
        members.split(',').map(async (id): Promise<Member> => ({
          id,
          name: id === account?.id ? 'Moi' : await recruitersApi.get(id).then(recruiterName, () => 'Un collègue'),
        })),
      ),
    ]);
    return { job, pipeline, people };
  }, [jobId, members]);
  const error = company.error ?? loaded.error;

  if (error) {
    return (
      <div className="page page--doc">
        {error.status === 404 || error.status === 403 ? (
          <EmptyState title="Offre introuvable">Cette offre n’existe pas ou n’appartient pas à votre entreprise.</EmptyState>
        ) : (
          <ErrorState error={error} onRetry={company.error ? company.reload : loaded.reload} />
        )}
      </div>
    );
  }
  if (!company.loading && !company.data) {
    return (
      <div className="page page--doc">
        <NoCompany />
      </div>
    );
  }
  if (loaded.loading || !loaded.data || !company.data) return <PageSkeleton />;

  const { job, pipeline, people } = loaded.data;
  return (
    <div className="page page--doc">
      {job && (
        <nav className="crumbs" aria-label="Fil d’Ariane">
          <Link to="/recruiter/jobs">Mes offres</Link>
          <span aria-hidden="true">/</span>
          <Link to={`/recruiter/jobs/${job.id}/candidates`}>{job.title}</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Étapes de recrutement</span>
        </nav>
      )}
      <PipelineForm
        key={jobId ?? 'default'}
        job={job}
        initial={pipeline}
        members={people}
        readOnly={!job && !isOwner(company.data, account?.id)}
      />
    </div>
  );
}

function PipelineForm({ job, initial, members, readOnly }: { job: Job | null; initial: Pipeline; members: Member[]; readOnly: boolean }) {
  const notify = useToast();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(() => toDraft(initial));
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'reset' | null>(null);
  const announced = (job?.recruitmentSteps ?? []).filter((s) => s.stage !== 'ACCEPTED');
  const targets = inOrder(draft.stages).filter((s) => s.name.trim());

  async function run(what: 'save' | 'reset', action: () => Promise<Pipeline>, done: string) {
    setBusy(what);
    setError(null);
    try {
      const pipeline = await action();
      setSaved(pipeline);
      setDraft(toDraft(pipeline));
      notify(done);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const found = stageErrors(draft.stages);
    setErrors(found);
    setError(Object.keys(found).length ? 'Corrigez le nom des étapes signalées.' : null);
    if (Object.keys(found).length) return;
    const request = toRequest(draft);
    void run('save', () => (job ? pipelinesApi.saveForJob(job.id, request) : pipelinesApi.saveDefault(request)), 'Étapes enregistrées.');
  }

  function reset() {
    if (!job || !window.confirm('Revenir aux étapes par défaut de l’entreprise ?')) return;
    setErrors({});
    void run('reset', () => pipelinesApi.resetJob(job.id), 'Cette offre suit les étapes par défaut.');
  }

  const setRule = (trigger: PipelineTrigger, patch: Partial<(typeof draft.rules)[PipelineTrigger]>) =>
    setDraft((d) => ({ ...d, rules: { ...d.rules, [trigger]: { ...d.rules[trigger], ...patch } } }));

  return (
    <>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Étapes de recrutement</h1>
          <p className="page-head__text">
            {job ? job.title : 'Les étapes par défaut de votre entreprise, pour chaque offre qui n’a pas les siennes.'}
          </p>
        </div>
      </header>
      {readOnly && <Alert tone="info">Seul un propriétaire de l’entreprise peut changer les étapes par défaut.</Alert>}
      {job && saved.source !== 'JOB' && (
        <Alert tone="info">
          Cette offre suit les étapes par défaut. Dès que vous enregistrez, elle garde les siennes.{' '}
          <Link className="text-link" to="/recruiter/pipeline">
            Voir les étapes par défaut
          </Link>
        </Alert>
      )}
      <form onSubmit={save} noValidate>
        <fieldset className="fieldset stages-form" disabled={readOnly || busy !== null}>
          {announced.length > 0 && (
            <span className="detail-actions">
              <Button variant="ghost" onClick={() => setDraft((d) => ({ ...d, stages: fromAnnounced(announced, d.stages) }))}>
                Reprendre les étapes annoncées dans l’offre
              </Button>
            </span>
          )}
          <StagesEditor
            values={draft.stages}
            errors={errors}
            members={members}
            onChange={(stages) => {
              setDraft((d) => ({ ...d, stages }));
              setErrors({});
            }}
          />
          <section className="panel stages__group" aria-label="Règles automatiques">
            <div>
              <h2 className="panel__title">Règles automatiques</h2>
              <p className="panel__sub">Une règle fait avancer un candidat. Accepter ou refuser reste toujours votre décision.</p>
            </div>
            {TRIGGERS.map(({ id, label, hint }) => {
              const rule = draft.rules[id];
              const active = targets.some((s) => s.key === rule.target);
              return (
                <div key={id} className="stages__rule">
                  <SelectField
                    label={label}
                    hint={hint}
                    placeholder="Ne rien faire"
                    value={active ? String(rule.target) : ''}
                    onChange={(e) => setRule(id, { target: e.target.value ? Number(e.target.value) : null })}
                    options={targets.map((s) => ({ value: String(s.key), label: `Passer à « ${s.name.trim()} »` }))}
                  />
                  {active && (
                    <>
                      <TemplatePicker values={KEEP_VARIABLES} onPick={(message) => setRule(id, { message })} />
                      <TextAreaField
                        label="Message au candidat (facultatif)"
                        rows={3}
                        maxLength={STATUS_MESSAGE_MAX}
                        value={rule.message}
                        onChange={(e) => setRule(id, { message: e.target.value })}
                        hint="Écrivez {prenom} et {offre} : ils sont remplacés pour chaque candidat."
                      />
                    </>
                  )}
                </div>
              );
            })}
          </section>
        </fieldset>
        {error && <Alert tone="error">{error}</Alert>}
        {!readOnly && (
          <div className="detail-actions stages__save">
            <Button type="submit" loading={busy === 'save'} disabled={busy !== null}>
              Enregistrer les étapes
            </Button>
            {job && saved.source === 'JOB' && (
              <Button variant="ghost" loading={busy === 'reset'} disabled={busy !== null} onClick={reset}>
                Revenir aux étapes par défaut
              </Button>
            )}
          </div>
        )}
      </form>
    </>
  );
}
