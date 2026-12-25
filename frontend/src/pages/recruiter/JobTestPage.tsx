import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { testsApi } from '../../api/jobExtras';
import { jobsApi } from '../../api/jobs';
import { Button } from '../../components/ui/Button';
import { SelectField, TextField } from '../../components/ui/Field';
import { Alert, ErrorState, PageSkeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { exerciseIssue, newExercise } from '../../lib/exercises';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { Job, TechnicalTest } from '../../types';
import { ExerciseEditor } from './ExerciseEditor';

const MAX_QUESTIONS = 30;
const MAX_EXERCISES = 10;
const EMPTY_QUESTION = { text: '', options: ['', ''], correct: 0 };

/** FE-JOB-12 : le test technique d'une offre, figé dès qu'un candidat le commence. */
export function JobTestPage() {
  useDocumentTitle('Test technique');
  const { jobId = '' } = useParams();
  const loaded = useAsync(async () => {
    const [job, test, results] = await Promise.all([jobsApi.get(jobId), testsApi.get(jobId), testsApi.results(jobId)]);
    return { job, test, taken: results.length };
  }, [jobId]);

  return (
    <div className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/recruiter/jobs">Mes offres</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Test technique</span>
      </nav>
      {loaded.error ? (
        <ErrorState error={loaded.error} onRetry={loaded.reload} />
      ) : !loaded.data ? (
        <PageSkeleton />
      ) : (
        <TestForm key={jobId} {...loaded.data} />
      )}
    </div>
  );
}

function TestForm({ job, test, taken }: { job: Job; test: TechnicalTest | null; taken: number }) {
  const notify = useToast();
  const [exists, setExists] = useState(Boolean(test));
  const [form, setForm] = useState<TechnicalTest>(test ?? { durationMinutes: 20, passScore: 60, skill: null, questions: [EMPTY_QUESTION] });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = taken > 0;
  const exercises = form.exercises ?? [];

  const setQuestion = (index: number, patch: Partial<TechnicalTest['questions'][number]>) =>
    setForm((f) => ({ ...f, questions: f.questions.map((q, i) => (i === index ? { ...q, ...patch } : q)) }));

  function issue() {
    if (!Number.isInteger(form.durationMinutes) || form.durationMinutes < 1 || form.durationMinutes > 180) return 'La durée va de 1 à 180 minutes.';
    if (!Number.isInteger(form.passScore) || form.passScore < 0 || form.passScore > 100) return 'La note minimale va de 0 à 100.';
    const bad = form.questions.findIndex((q) => !q.text.trim() || q.options.some((o) => !o.trim()));
    if (bad >= 0) return `Question ${bad + 1} : complétez la question et toutes ses réponses.`;
    for (const [i, exercise] of exercises.entries()) {
      const missing = exerciseIssue(exercise);
      if (missing) return `Exercice ${i + 1} : ${missing}`;
    }
    return form.questions.length || exercises.length ? null : 'Ajoutez au moins une question ou un exercice de code.';
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const found = issue();
    setError(found);
    if (found) return;
    void run(async () => {
      setForm(await testsApi.save(job.id, { ...form, exercises: exercises.length ? exercises : undefined }));
      setExists(true);
      notify('Test enregistré.');
    });
  }

  function remove() {
    if (!window.confirm('Supprimer le test de cette offre ?')) return;
    void run(async () => {
      await testsApi.remove(job.id);
      setExists(false);
      setForm({ durationMinutes: 20, passScore: 60, skill: null, questions: [EMPTY_QUESTION] });
      notify('Test supprimé.');
    });
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Test technique</h1>
          <p className="page-head__text">{job.title}. Chaque candidat le passe une seule fois, après avoir postulé.</p>
        </div>
      </header>
      {locked && (
        <Alert tone="info">
          Un candidat a déjà commencé ce test : il ne peut plus changer. Les notes sont dans le{' '}
          <Link className="text-link" to={`/recruiter/jobs/${job.id}/candidates`}>
            classement
          </Link>
          .
        </Alert>
      )}
      <form className="panel form" onSubmit={save} noValidate>
        <fieldset className="fieldset" disabled={locked}>
          <div className="form-row">
            <TextField label="Durée (minutes)" type="number" min={1} max={180} value={form.durationMinutes || ''} onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })} />
            <TextField label="Note minimale (%)" type="number" min={0} max={100} value={form.passScore} onChange={(e) => setForm({ ...form, passScore: Number(e.target.value) })} />
            <SelectField
              label="Compétence évaluée"
              placeholder="Aucune"
              value={form.skill ?? ''}
              onChange={(e) => setForm({ ...form, skill: e.target.value || null })}
              options={[...new Set([...job.requiredSkills.map((s) => s.name), ...(form.skill ? [form.skill] : [])])].map((s) => ({ value: s, label: s }))}
              hint="Un test réussi ajoute un badge au profil du candidat."
            />
          </div>
          {form.questions.map((q, i) => (
            <fieldset key={i} className="fieldset">
              <legend className="field__label">Question {i + 1}</legend>
              <TextField label="Question" maxLength={500} value={q.text} onChange={(e) => setQuestion(i, { text: e.target.value })} />
              {q.options.map((option, o) => (
                <div key={o} className="test-option">
                  <input
                    type="radio"
                    name={`correct-${i}`}
                    checked={q.correct === o}
                    onChange={() => setQuestion(i, { correct: o })}
                    aria-label={`Réponse ${o + 1} : bonne réponse`}
                  />
                  <TextField label={`Réponse ${o + 1}`} maxLength={200} value={option} onChange={(e) => setQuestion(i, { options: q.options.map((x, at) => (at === o ? e.target.value : x)) })} />
                </div>
              ))}
              <p className="field__hint">Cochez la bonne réponse.</p>
              <span className="detail-actions">
                {q.options.length < 6 && (
                  <Button variant="quiet" onClick={() => setQuestion(i, { options: [...q.options, ''] })}>
                    Ajouter une réponse
                  </Button>
                )}
                {q.options.length > 2 && (
                  <Button variant="quiet" onClick={() => setQuestion(i, { options: q.options.slice(0, -1), correct: Math.min(q.correct, q.options.length - 2) })}>
                    Retirer la dernière réponse
                  </Button>
                )}
                {(form.questions.length > 1 || exercises.length > 0) && (
                  <Button variant="quiet" onClick={() => setForm({ ...form, questions: form.questions.filter((_, at) => at !== i) })}>
                    Retirer la question
                  </Button>
                )}
              </span>
            </fieldset>
          ))}
          {form.questions.length < MAX_QUESTIONS && (
            <span>
              <Button variant="ghost" onClick={() => setForm({ ...form, questions: [...form.questions, EMPTY_QUESTION] })}>
                Ajouter une question
              </Button>
            </span>
          )}
          {exercises.map((e, i) => (
            <ExerciseEditor
              key={i}
              number={i + 1}
              exercise={e}
              locked={locked}
              onChange={(next) => setForm((f) => ({ ...f, exercises: (f.exercises ?? []).map((x, at) => (at === i ? next : x)) }))}
              onRemove={() => setForm((f) => ({ ...f, exercises: (f.exercises ?? []).filter((_, at) => at !== i) }))}
            />
          ))}
          {exercises.length < MAX_EXERCISES && (
            <span>
              <Button variant="ghost" onClick={() => setForm({ ...form, exercises: [...exercises, newExercise()] })}>
                Ajouter un exercice de code
              </Button>
            </span>
          )}
        </fieldset>
        {error && <Alert tone="error">{error}</Alert>}
        {!locked && (
          <div className="detail-actions">
            <Button type="submit" loading={busy}>
              Enregistrer le test
            </Button>
            {exists && (
              <Button variant="danger" disabled={busy} onClick={remove}>
                Supprimer le test
              </Button>
            )}
          </div>
        )}
      </form>
    </>
  );
}
