import { useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { applicationsApi } from '../../api/applications';
import { authApi } from '../../api/auth';
import { candidatesApi, CV_MAX_BYTES, CV_TYPES } from '../../api/candidates';
import { jobsApi } from '../../api/jobs';
import { HOME_BY_ROLE, useAuth } from '../../auth/context';
import { COVER_LETTER_MAX } from '../../components/domain/ApplyButton';
import { FirstInterviewAnnouncement } from '../../components/domain/FirstInterviewAnnouncement';
import { ScreeningFields } from '../../components/domain/ScreeningFields';
import { Button, ButtonLink } from '../../components/ui/Button';
import { FieldShell, TextAreaField, TextField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { jobPath, loginPath } from '../../lib/audience';
import { toUiError } from '../../lib/errors';
import { toReplies, unansweredQuestion, type Answers } from '../../lib/screening';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { Account } from '../../types';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const cvIssue = (file: File | null) => {
  if (!file) return 'Ajoutez votre CV.';
  if (!CV_TYPES.includes(file.type)) return 'Le CV doit être un fichier PDF, Word (.docx), PNG ou JPG.';
  return file.size > CV_MAX_BYTES ? 'Le CV ne doit pas dépasser 5 Mo.' : undefined;
};

/**
 * FE-JOB-25 — postuler sans compte : le formulaire crée le compte, le profil et la candidature. Celle-ci n'arrive chez
 * le recruteur qu'une fois l'adresse e-mail confirmée (BE-APP-11).
 */
export function QuickApplyPage() {
  const { jobId = '' } = useParams();
  const { status, account } = useAuth();
  const job = useAsync(() => jobsApi.get(jobId), [jobId]);
  useDocumentTitle(job.data ? `Postuler : ${job.data.title}` : 'Postuler');
  /** True from the first submission: the account it creates must not send the candidate to another page. */
  const [started, setStarted] = useState(false);

  if (status === 'loading' || (job.loading && !job.data)) return <PageSkeleton />;
  if (account?.role === 'CANDIDATE' && !started) return <Navigate to={jobPath(jobId, 'candidate')} replace />;
  if (job.error || !job.data) {
    return (
      <div className="page page--doc">
        {job.error?.status === 404 ? (
          <EmptyState title="Offre introuvable" action={<ButtonLink to="/jobs">Retour aux offres</ButtonLink>}>
            Cette offre a peut-être été clôturée ou retirée par l’entreprise.
          </EmptyState>
        ) : (
          job.error && <ErrorState error={job.error} onRetry={job.reload} />
        )}
      </div>
    );
  }
  if (account && account.role !== 'CANDIDATE') {
    return (
      <div className="page page--doc">
        <EmptyState title="Réservé aux candidats" action={<ButtonLink to={HOME_BY_ROLE[account.role]}>Aller à mon espace</ButtonLink>}>
          Déconnectez-vous pour postuler avec une autre adresse e-mail.
        </EmptyState>
      </div>
    );
  }
  const { title, companyName, location, screeningQuestions } = job.data;
  return (
    <div className="page page--form">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/jobs">Offres</Link>
        <span aria-hidden="true">/</span>
        <Link to={jobPath(jobId)}>{title}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Postuler</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">{title}</h1>
          <p className="page-head__text">{[companyName, location].filter(Boolean).join(' · ')}</p>
        </div>
      </header>
      <FirstInterviewAnnouncement jobId={jobId} />
      <QuickApplyForm jobId={jobId} questions={screeningQuestions ?? []} onStart={() => setStarted(true)} />
    </div>
  );
}

type Field = 'firstName' | 'lastName' | 'email' | 'password' | 'cv';

function QuickApplyForm({ jobId, questions, onStart }: {
  jobId: string;
  questions: NonNullable<Awaited<ReturnType<typeof jobsApi.get>>['screeningQuestions']>;
  onStart: () => void;
}) {
  const { register, login } = useAuth();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '', letter: '' });
  const [cv, setCv] = useState<File | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [visited, setVisited] = useState<Partial<Record<Field, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<{ message: string; accountExists?: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  /** The account exists: its address and password no longer change here. */
  const [locked, setLocked] = useState(false);
  const [sent, setSent] = useState<{ waiting: boolean } | null>(null);
  /** What is already done: a second attempt after a failure starts from there. */
  const done = useRef<{ registered?: boolean; account?: Account; profile?: boolean; cv?: File }>({});
  const formRef = useRef<HTMLFormElement>(null);

  const problems: Partial<Record<Field, string>> = {
    firstName: form.firstName.trim() ? undefined : 'Le prénom est obligatoire.',
    lastName: form.lastName.trim() ? undefined : 'Le nom est obligatoire.',
    email: EMAIL.test(form.email.trim()) ? undefined : 'Saisissez un email valide, par exemple prenom.nom@mail.tn.',
    password: form.password.length < 8 ? 'Au moins 8 caractères.' : form.password.length > 72 ? '72 caractères au maximum.' : undefined,
    cv: cvIssue(cv),
  };
  const questionErrors = Object.fromEntries(
    questions.map((q) => [q.id, submitted && q.required && !answers[q.id]?.trim() ? 'Répondez à cette question.' : undefined]),
  );
  const error = (field: Field) => (submitted || visited[field] ? problems[field] : undefined) ?? serverErrors[field];
  const field = (name: 'firstName' | 'lastName' | 'email' | 'password') => ({
    value: form[name],
    error: error(name),
    required: true,
    onChange: (e: { target: { value: string } }) => {
      setForm((f) => ({ ...f, [name]: e.target.value }));
      setServerErrors(({ [name]: _fixed, ...others }) => others);
    },
    onBlur: () => setVisited((v) => ({ ...v, [name]: true })),
  });

  async function send() {
    const step = done.current;
    const email = form.email.trim();
    if (!step.account) {
      if (!step.registered) {
        await register({ email, password: form.password, role: 'CANDIDATE' });
        step.registered = true;
      }
      step.account = await login(email, form.password);
    }
    if (!step.profile) {
      await candidatesApi.saveMyProfile({
        firstName: form.firstName.trim(), lastName: form.lastName.trim(), email, phone: null, location: null,
        skills: [], experiences: [], education: [], languages: [], headline: null, about: null,
        certifications: [], softSkills: [], interests: [],
      });
      step.profile = true;
    }
    if (cv && step.cv !== cv) {
      await candidatesApi.uploadCv(cv);
      step.cv = cv;
    }
    const waiting = step.account.emailVerified === false;
    const letter = form.letter.trim() || undefined;
    await applicationsApi[waiting ? 'applyPending' : 'apply'](jobId, letter, toReplies(questions, answers));
    return { waiting };
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setFailure(null);
    if (Object.values(problems).some(Boolean) || unansweredQuestion(questions, answers)) {
      // Once the messages are on screen.
      setTimeout(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setSending(true);
    onStart();
    try {
      setSent(await send());
      window.scrollTo(0, 0);
    } catch (err) {
      const ui = toUiError(err);
      const accountExists = ui.status === 409 && !done.current.registered;
      setServerErrors(ui.fieldErrors);
      setFailure({ message: accountExists ? 'Un compte existe déjà avec cet email.' : ui.message, accountExists });
    } finally {
      setLocked(Boolean(done.current.registered));
      setSending(false);
    }
  }

  if (sent) return <Sent waiting={sent.waiting} email={form.email.trim()} />;

  return (
    <form ref={formRef} className="panel form" onSubmit={onSubmit} noValidate>
      <p className="muted">
        Déjà inscrit·e ? <Link to={loginPath(jobPath(jobId))}>Connectez-vous</Link> pour postuler avec votre profil.
      </p>
      <div className="form-row">
        <TextField label="Prénom" autoComplete="given-name" maxLength={100} {...field('firstName')} />
        <TextField label="Nom" autoComplete="family-name" maxLength={100} {...field('lastName')} />
      </div>
      <TextField label="Email" type="email" autoComplete="email" readOnly={locked} {...field('email')} />
      <TextField
        label="Choisissez un mot de passe"
        type="password"
        autoComplete="new-password"
        readOnly={locked}
        hint="Entre 8 et 72 caractères. Il vous servira à suivre votre candidature."
        {...field('password')}
      />
      <FieldShell label="CV" hint="PDF, Word, PNG ou JPG, 5 Mo au maximum." error={error('cv')}>
        {({ id, describedBy, invalid }) => (
          <input
            id={id}
            className="input"
            type="file"
            accept={CV_TYPES.join(',')}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            required
            onChange={(e) => {
              setCv(e.target.files?.[0] ?? null);
              setVisited((v) => ({ ...v, cv: true }));
            }}
          />
        )}
      </FieldShell>
      <ScreeningFields questions={questions} answers={answers} onChange={setAnswers} errors={questionErrors} />
      <TextAreaField
        label="Lettre de motivation (facultative)"
        rows={5}
        maxLength={COVER_LETTER_MAX}
        value={form.letter}
        onChange={(e) => setForm((f) => ({ ...f, letter: e.target.value }))}
        error={serverErrors.coverLetter}
      />
      {failure && (
        <Alert tone="error">
          {failure.message} {failure.accountExists && <Link to={loginPath(jobPath(jobId))}>Se connecter pour postuler</Link>}
        </Alert>
      )}
      <Button type="submit" size="lg" block loading={sending}>
        Envoyer ma candidature
      </Button>
      <p className="field__hint">
        Un compte candidat est créé à cette adresse. Vos données sont traitées selon le RGPD et vous pouvez tout supprimer depuis
        votre profil.
      </p>
    </form>
  );
}

function Sent({ waiting, email }: { waiting: boolean; email: string }) {
  const [resent, setResent] = useState<string | null>(null);

  async function resend() {
    try {
      await authApi.resendVerification();
      setResent('Un nouveau lien vient d’être envoyé.');
    } catch (err) {
      setResent(toUiError(err).message);
    }
  }

  if (!waiting) {
    return (
      <div className="panel form" role="status">
        <h2 className="panel__title">Candidature envoyée</h2>
        <p>Suivez-la depuis votre espace, avec votre score expliqué.</p>
        <ButtonLink to="/candidate/applications">Suivre ma candidature</ButtonLink>
      </div>
    );
  }
  return (
    <div className="panel form" role="status">
      <h2 className="panel__title">Plus qu’une étape : confirmez votre adresse</h2>
      <p>
        Ouvrez le lien envoyé à <strong>{email}</strong>. Votre candidature part dès que l’adresse est confirmée.
      </p>
      <div className="detail-actions">
        <ButtonLink to="/candidate/profile">Compléter mon profil</ButtonLink>
        <Button variant="ghost" onClick={resend}>
          Renvoyer le lien
        </Button>
      </div>
      {resent && <p className="muted">{resent}</p>}
    </div>
  );
}
