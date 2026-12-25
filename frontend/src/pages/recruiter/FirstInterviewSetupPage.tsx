import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { firstInterviewsApi } from '../../api/firstInterviews';
import { jobsApi } from '../../api/jobs';
import { Button, ButtonLink } from '../../components/ui/Button';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { CRITERION_MAX, DAYS_TO_ANSWER, isPrivateTopic, MAX_QUESTIONS, QUESTION_MAX, questionErrors, RETENTION } from '../../lib/firstInterview';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { FirstInterviewQuestion, FirstInterviewSetup, Job } from '../../types';

/** FE-AIINT-01 — le premier entretien d'une offre : questions, relances, délais et invitation. */
export function FirstInterviewSetupPage() {
  useDocumentTitle('Premier entretien');
  const jobId = useParams().jobId!;
  const page = useAsync(async () => {
    const [job, setup] = await Promise.all([jobsApi.get(jobId), firstInterviewsApi.setup(jobId)]);
    return { job, setup };
  }, [jobId]);

  if (page.error) {
    return (
      <div className="page page--doc">
        {page.error.status === 404 || page.error.status === 403 ? (
          <EmptyState title="Offre introuvable" action={<ButtonLink to="/recruiter/jobs">Retour à mes offres</ButtonLink>}>
            Cette offre n’existe pas ou n’appartient pas à votre entreprise.
          </EmptyState>
        ) : (
          <ErrorState error={page.error} onRetry={page.reload} />
        )}
      </div>
    );
  }
  if (!page.data) return <PageSkeleton />;
  const { job, setup } = page.data;
  return (
    <div className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/recruiter/jobs">Mes offres</Link>
        <span aria-hidden="true">/</span>
        <Link to={`/recruiter/jobs/${job.id}/candidates`}>{job.title}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Premier entretien</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Premier entretien</h1>
          <p className="page-head__text">{job.title}</p>
        </div>
      </header>
      <SetupForm key={job.id} job={job} initial={setup} onSaved={(saved) => page.setData({ job, setup: saved })} />
    </div>
  );
}

function SetupForm({ job, initial, onSaved }: { job: Job; initial: FirstInterviewSetup; onSaved: (setup: FirstInterviewSetup) => void }) {
  const notify = useToast();
  const [form, setForm] = useState(initial);
  const [days, setDays] = useState(String(initial.daysToAnswer));
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { questions } = form;
  const issues = questionErrors(questions);
  const daysIssue = /^\d+$/.test(days) && Number(days) >= DAYS_TO_ANSWER.min && Number(days) <= DAYS_TO_ANSWER.max ? undefined : 'Entre 2 et 30 jours.';
  const skills = job.requiredSkills.map((s) => s.name).filter((name) => !questions.some((q) => q.criterion.trim().toLowerCase() === name.toLowerCase()));

  const patch = (next: Partial<FirstInterviewSetup>) => setForm((f) => ({ ...f, ...next }));
  const change = (at: number, next: Partial<FirstInterviewQuestion>) => patch({ questions: questions.map((q, i) => (i === at ? { ...q, ...next } : q)) });

  function moveUp(at: number) {
    const next = [...questions];
    [next[at - 1], next[at]] = [next[at], next[at - 1]];
    patch({ questions: next });
  }

  function addSkill(skill: string) {
    const text = `Racontez une réalisation où vous avez utilisé ${skill} : qu’avez-vous fait vous-même, et avec quel résultat ?`;
    patch({ questions: [...questions, { criterion: skill.slice(0, CRITERION_MAX), text }] });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setChecked(true);
    if (daysIssue || issues.some((i) => i.criterion || i.text)) return setError('Corrigez les champs signalés.');
    setBusy(true);
    setError(null);
    try {
      const { enabled, autoInvite, followUps, retentionDays } = form;
      const saved = await firstInterviewsApi.saveSetup(job.id, {
        enabled, autoInvite: enabled && autoInvite, followUps, retentionDays,
        daysToAnswer: Number(days),
        questions: questions.map((q) => ({ criterion: q.criterion.trim(), text: q.text.trim() })),
      });
      setForm(saved);
      onSaved(saved);
      notify('Premier entretien enregistré.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} noValidate>
      <fieldset className="fieldset stages-form" disabled={busy}>
        <section className="panel stages__group" aria-label="Utilisation">
          <p>
            Le candidat répond quand il veut. L’IA pose vos questions, relance si une réponse est incomplète, puis relève des passages pour
            chaque critère. Vous lisez et vous décidez.
          </p>
          <label className="check">
            <input type="checkbox" checked={form.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
            Proposer un premier entretien pour cette offre
          </label>
          {form.enabled && (
            <label className="check">
              <input type="checkbox" checked={form.autoInvite} onChange={(e) => patch({ autoInvite: e.target.checked })} />
              Inviter automatiquement chaque nouvelle candidature
            </label>
          )}
          <p className="field__hint">
            C’est annoncé sur l’offre. Un candidat peut refuser l’IA : il répond alors aux mêmes questions sur un formulaire.
          </p>
        </section>

        <section className="panel stages__group" aria-label="Questions">
          <div>
            <h2 className="panel__title">Questions</h2>
            <p className="panel__sub">Les mêmes, dans le même ordre, pour tous les candidats. Une question par critère, 8 au plus.</p>
          </div>
          <ol className="stages__list">
            {questions.map((q, at) => (
              // By position: moving a question changes the texts, and the button used keeps the focus.
              <li key={at} className="stages__item">
                <TextField
                  label={`Critère ${at + 1}`}
                  maxLength={CRITERION_MAX}
                  value={q.criterion}
                  error={checked ? issues[at].criterion : undefined}
                  onChange={(e) => change(at, { criterion: e.target.value })}
                />
                <TextAreaField
                  label={`Question ${at + 1}`}
                  rows={2}
                  maxLength={QUESTION_MAX}
                  value={q.text}
                  error={checked ? issues[at].text : undefined}
                  onChange={(e) => change(at, { text: e.target.value })}
                />
                {isPrivateTopic(`${q.criterion} ${q.text}`) && (
                  <Alert tone="warning">Cette question semble toucher à la vie privée. Demandez seulement ce qui a un lien avec le poste.</Alert>
                )}
                <span className="detail-actions">
                  <Button variant="quiet" disabled={at === 0} aria-label={`Monter la question ${at + 1}`} onClick={() => moveUp(at)}>
                    Monter
                  </Button>
                  <Button
                    variant="quiet"
                    disabled={questions.length === 1}
                    aria-label={`Retirer la question ${at + 1}`}
                    onClick={() => patch({ questions: questions.filter((_, i) => i !== at) })}
                  >
                    Retirer
                  </Button>
                </span>
              </li>
            ))}
          </ol>
          {questions.length < MAX_QUESTIONS && (
            <div className="stack">
              <span>
                <Button variant="ghost" onClick={() => patch({ questions: [...questions, { criterion: '', text: '' }] })}>
                  Ajouter une question
                </Button>
              </span>
              {skills.length > 0 && (
                <SelectField
                  label="Ajouter une question sur une compétence de l’offre"
                  placeholder="Choisir une compétence"
                  value=""
                  onChange={(e) => e.target.value && addSkill(e.target.value)}
                  options={skills.map((name) => ({ value: name, label: name }))}
                />
              )}
            </div>
          )}
        </section>

        <section className="panel stages__group" aria-label="Relances et délais">
          <h2 className="panel__title">Relances et délais</h2>
          <SelectField
            label="Relances de l’IA par question"
            value={String(form.followUps)}
            onChange={(e) => patch({ followUps: Number(e.target.value) })}
            options={[
              { value: '0', label: 'Aucune' },
              { value: '1', label: 'Une au plus' },
              { value: '2', label: 'Deux au plus' },
            ]}
          />
          <TextField
            label="Jours pour répondre"
            type="number"
            min={DAYS_TO_ANSWER.min}
            max={DAYS_TO_ANSWER.max}
            value={days}
            error={checked ? daysIssue : undefined}
            onChange={(e) => setDays(e.target.value)}
          />
          <SelectField
            label="Effacer les réponses après"
            hint="Transcription, enregistrements et notes compris. Le candidat est informé de cette durée."
            value={String(form.retentionDays)}
            onChange={(e) => patch({ retentionDays: Number(e.target.value) })}
            options={[...new Set([...RETENTION, form.retentionDays])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: `${n} jours` }))}
          />
          <p className="field__hint">Un changement ne concerne que les prochaines invitations.</p>
        </section>
      </fieldset>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions stages__save">
        <Button type="submit" loading={busy}>
          Enregistrer
        </Button>
        {initial.saved && initial.enabled && (
          <ButtonLink variant="ghost" to={`/recruiter/jobs/${job.id}/candidates`}>
            Choisir les candidats à inviter
          </ButtonLink>
        )}
      </div>
    </form>
  );
}
