import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { candidatesApi, type CandidateProfileRequest } from '../../api/candidates';
import { useAuth } from '../../auth/context';
import { CompletenessCard } from '../../components/domain/CompletenessCard';
import { SkillBadges } from '../../components/domain/SkillBadges';
import { Button } from '../../components/ui/Button';
import { TextAreaField, TextField } from '../../components/ui/Field';
import { Alert, ErrorState, PageSkeleton } from '../../components/ui/States';
import { TagInput } from '../../components/ui/TagInput';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { formatDate } from '../../lib/format';
import { ABOUT_MAX, HEADLINE_MAX, MAX_INTERESTS, MAX_SOFT_SKILLS, SOFT_SKILL_SUGGESTIONS } from '../../lib/profile';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { storage } from '../../lib/storage';
import type { CandidateProfile, CVParsingResult } from '../../types';
import { CertificationsEditor } from './profile/CertificationsEditor';
import { CvPanel } from './profile/CvPanel';
import { DeleteAccountPanel } from './profile/DeleteAccountPanel';
import { ExportDataPanel } from './profile/ExportDataPanel';
import { PhotoField } from './profile/PhotoField';
import { PortfolioPanel } from './profile/PortfolioPanel';
import { PreferencesPanel } from './profile/PreferencesPanel';
import { ResumePanel } from './profile/ResumePanel';
import { VisibilityPanel } from './profile/VisibilityPanel';
import { CvSuggestions } from './profile/CvSuggestions';
import { EducationEditor, ExperienceEditor } from './profile/Editors';
import { LanguagesEditor, SkillLevelsEditor } from './profile/LevelEditors';
import { applySuggestions, EMPTY, newSuggestions, toForm, validate } from './profile/form';

export function CandidateProfilePage() {
  useDocumentTitle('Mon profil');
  const profile = useAsync(
    () => candidatesApi.getMyProfile().catch((e) => (toUiError(e).status === 404 ? null : Promise.reject(e))),
    [],
  );

  if (profile.error) {
    return (
      <div className="page page--doc">
        <ErrorState error={profile.error} onRetry={profile.reload} />
      </div>
    );
  }
  if (profile.loading) return <PageSkeleton />;
  // Mounted once the profile is known, so the form starts from it without syncing state in an effect.
  return <ProfileEditor existing={profile.data ?? null} onSaved={profile.setData} />;
}

const STEPS = ['Informations', 'Expérience', 'Compétences'];

/** Étape qui contient le champ en erreur (clés de validate() : « experiences[0].title », « email »…). */
const stepOf = (key: string) => (/^(experiences|education|certifications)/.test(key) ? 1 : /^(skills|languages|softSkills|interests)/.test(key) ? 2 : 0);

function readDraft(key: string): { form: CandidateProfileRequest; step: number } | null {
  try {
    return JSON.parse(storage.get(key) ?? 'null');
  } catch {
    return null;
  }
}

function ProfileEditor({ existing, onSaved }: {
  existing: CandidateProfile | null;
  onSaved: (profile: CandidateProfile) => void;
}) {
  const notify = useToast();
  const [params] = useSearchParams();
  const { state, hash } = useLocation();
  const notice = (state as { notice?: string } | null)?.notice;
  const { account } = useAuth();
  const baseline = existing ? toForm(existing) : EMPTY;
  const baselineJson = JSON.stringify(baseline);
  // A draft survives reloads and step changes until the profile is saved.
  const draftKey = `smartrecruit_profile_draft:${account?.id}`;
  const [restored] = useState(() => readDraft(draftKey));
  const [discarded, setDiscarded] = useState(false);
  const [form, setForm] = useState<CandidateProfileRequest>(
    // A draft older than a field of the form does not have it.
    () => ({ ...baseline, ...restored?.form }),
  );
  const [step, setStep] = useState(() => (STEPS[Number(params.get('step')) - 1] ? Number(params.get('step')) - 1 : (restored?.step ?? 0)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Links of the dashboard (FE-USER-14) lead to a panel of this page: #cv, #recherche.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [hash]);

  useEffect(() => {
    if (JSON.stringify(form) === baselineJson) storage.remove(draftKey);
    else storage.set(draftKey, JSON.stringify({ form, step }));
  }, [form, step, baselineJson, draftKey]);

  const set = <K extends keyof CandidateProfileRequest>(key: K, value: CandidateProfileRequest[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function persist(next: CandidateProfileRequest, message: string) {
    setFormError(null);
    const found = validate(next);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      setStep(stepOf(first));
      setFormError('Certains champs sont à corriger.');
      return false;
    }
    setSaving(true);
    try {
      const saved = await candidatesApi.saveMyProfile({
        ...next,
        phone: next.phone?.trim() || null,
        location: next.location?.trim() || null,
        headline: next.headline?.trim() || null,
        about: next.about?.trim() || null,
      });
      storage.remove(draftKey);
      onSaved(saved);
      notify(message);
      return true;
    } catch (err) {
      const ui = toUiError(err);
      setErrors(ui.fieldErrors);
      setFormError(ui.message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  function next() {
    const here = Object.entries(validate(form)).filter(([key]) => stepOf(key) === step);
    setErrors(Object.fromEntries(here));
    if (here.length === 0) setStep(step + 1);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    return persist(form, existing ? 'Profil enregistré.' : 'Profil créé. Vous pouvez maintenant déposer votre CV.');
  }

  // The AI's reading of the CV, offered for validation once the analysis is DONE.
  const analysed = existing?.cvAnalysisStatus === 'DONE';
  const suggestions = useAsync(
    () =>
      analysed
        ? candidatesApi.cvSuggestions().catch((e) => (toUiError(e).status === 404 ? null : Promise.reject(e)))
        : Promise.resolve(null),
    [analysed, existing?.cvParsedAt],
  );
  const dismissKey = `smartrecruit_cv_suggestions_dismissed:${existing?.cvParsedAt}`;
  const [dismissedNow, setDismissedNow] = useState<string | null>(null);
  const dismissed = dismissedNow === dismissKey || storage.get(dismissKey) === '1';
  const found = suggestions.data ? newSuggestions(form, suggestions.data) : null;
  const hasNew = found !== null && Object.values(found).some((items) => items.length > 0);

  async function applyPicked(picked: CVParsingResult) {
    const merged = applySuggestions(form, picked);
    setForm(merged);
    // What the candidate left unticked counts as ignored: the panel does not come back for this analysis.
    if (await persist(merged, 'Données du CV ajoutées à votre profil.')) dismissSuggestions();
  }

  function dismissSuggestions() {
    storage.set(dismissKey, '1');
    setDismissedNow(dismissKey);
  }

  const fieldError = (key: string) => errors[key];
  /** A list field, or the first error of one of its elements (`skills[2].level` from user-service). */
  const listError = (key: string) =>
    errors[key] ?? Object.entries(errors).find(([k]) => k.startsWith(`${key}[`))?.[1];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Mon profil</h1>
          <p className="page-head__text">
            Ce que vous renseignez ici sert à calculer vos scores. Les recruteurs voient votre profil quand vous postulez.
          </p>
        </div>
        {existing && <p className="muted">Mis à jour le {formatDate(existing.updatedAt)}</p>}
      </header>

      {notice && (
        <div style={{ marginBottom: 'var(--space-6)' }}>
          <Alert tone="warning" title="Une étape manque avant de postuler">
            {notice}
          </Alert>
        </div>
      )}

      {!existing && (
        <div style={{ marginBottom: 'var(--space-6)' }}>
          <Alert tone="info" title={params.get('welcome') ? 'Bienvenue sur SmartRecruit' : 'Profil à créer'}>
            Commencez par votre identité et vos compétences, puis déposez votre CV : l’analyse complétera votre profil.
          </Alert>
        </div>
      )}

      {suggestions.error ? (
        <div style={{ marginBottom: 'var(--space-6)' }}>
          <ErrorState error={suggestions.error} onRetry={suggestions.reload} />
        </div>
      ) : (
        found &&
        hasNew &&
        !dismissed && (
          <div style={{ marginBottom: 'var(--space-6)' }}>
            <CvSuggestions found={found} busy={saving} onApply={applyPicked} onDismiss={dismissSuggestions} />
          </div>
        )
      )}

      {existing && <CompletenessCard profile={existing} identity />}

      <div className="split">
        <div className="stack stack--lg">
        <form className="stack stack--lg" onSubmit={onSubmit} noValidate>
          <nav className="steps" aria-label="Étapes du profil">
            <ol className="steps__list">
              {STEPS.map((label, i) => (
                <li key={label}>
                  <button
                    type="button"
                    className="steps__item"
                    aria-current={i === step ? 'step' : undefined}
                    onClick={() => setStep(i)}
                  >
                    <span className="steps__num" aria-hidden="true">
                      {i + 1}
                    </span>
                    {label}
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          {restored && !discarded && JSON.stringify(restored.form) !== baselineJson && (
            <Alert
              tone="info"
              title="Brouillon restauré"
              action={
                <Button
                  variant="ghost"
                  onClick={() => {
                    setForm(baseline);
                    setStep(0);
                    setDiscarded(true);
                  }}
                >
                  Repartir du profil enregistré
                </Button>
              }
            >
              Vos modifications non enregistrées ont été récupérées sur cet appareil.
            </Alert>
          )}

          {step === 0 && (
          <section className="panel form" aria-labelledby="id-title">
            <h2 className="panel__title" id="id-title">
              Identité
            </h2>
            <PhotoField profile={existing} onSaved={onSaved} />
            <div className="form-row">
              <TextField label="Prénom" autoComplete="given-name" value={form.firstName} onChange={(e) => set('firstName', e.target.value)} error={fieldError('firstName')} required />
              <TextField label="Nom" autoComplete="family-name" value={form.lastName} onChange={(e) => set('lastName', e.target.value)} error={fieldError('lastName')} required />
            </div>
            <TextField
              label="Email de contact"
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={(e) => set('email', e.target.value)}
              hint="Visible par les recruteurs. Il peut être différent de l’email de votre compte."
              error={fieldError('email')}
              required
            />
            <div className="form-row">
              <TextField label="Téléphone" type="tel" autoComplete="tel" placeholder="+216 22 418 730" value={form.phone ?? ''} onChange={(e) => set('phone', e.target.value)} error={fieldError('phone')} />
              <TextField label="Ville" autoComplete="address-level2" placeholder="Tunis" value={form.location ?? ''} onChange={(e) => set('location', e.target.value)} error={fieldError('location')} />
            </div>
            <TextField
              label="Titre professionnel"
              placeholder="Développeuse backend Java"
              maxLength={HEADLINE_MAX}
              value={form.headline ?? ''}
              onChange={(e) => set('headline', e.target.value)}
              hint="Affiché sous votre nom dans le classement des candidats."
              error={fieldError('headline')}
            />
            <TextAreaField
              label="Présentation"
              rows={5}
              maxLength={ABOUT_MAX}
              value={form.about ?? ''}
              onChange={(e) => set('about', e.target.value)}
              hint={`Ce que vous faites et ce qui vous motive, en quelques phrases. ${(form.about ?? '').length} / ${ABOUT_MAX}`}
              error={fieldError('about')}
            />
          </section>
          )}

          {step === 2 && (
          <section className="panel form" aria-labelledby="skills-title">
            <h2 className="panel__title" id="skills-title">
              Compétences et langues
            </h2>
            <SkillLevelsEditor values={form.skills} onChange={(v) => set('skills', v)} error={listError('skills')} />
            <SkillBadges />
            <LanguagesEditor values={form.languages} onChange={(v) => set('languages', v)} error={listError('languages')} />
            <TagInput
              label="Soft skills"
              values={form.softSkills}
              onChange={(v) => set('softSkills', v)}
              placeholder="Rigueur, Écoute…"
              max={MAX_SOFT_SKILLS}
              suggestions={SOFT_SKILL_SUGGESTIONS}
              hint={`${MAX_SOFT_SKILLS} au maximum : choisissez une suggestion ou ajoutez la vôtre avec Entrée.`}
              error={listError('softSkills')}
            />
            <TagInput
              label="Centres d’intérêt"
              values={form.interests}
              onChange={(v) => set('interests', v)}
              placeholder="Échecs, Randonnée…"
              max={MAX_INTERESTS}
              hint={`${MAX_INTERESTS} au maximum.`}
              error={listError('interests')}
            />
          </section>
          )}

          {step === 1 && (
            <>
              <ExperienceEditor items={form.experiences} onChange={(v) => set('experiences', v)} errors={errors} />
              <EducationEditor items={form.education} onChange={(v) => set('education', v)} errors={errors} />
              <CertificationsEditor items={form.certifications} onChange={(v) => set('certifications', v)} errors={errors} />
            </>
          )}

          <div className="form-footer">
            {formError && <Alert tone="error">{formError}</Alert>}
            <div className="detail-actions">
              {step > 0 && (
                <Button variant="ghost" onClick={() => setStep(step - 1)}>
                  Précédent
                </Button>
              )}
              {step < STEPS.length - 1 && (
                <Button variant="ghost" onClick={next}>
                  Suivant
                </Button>
              )}
              <Button type="submit" size="lg" loading={saving}>
                {existing ? 'Enregistrer le profil' : 'Créer mon profil'}
              </Button>
            </div>
          </div>
        </form>
        {existing && <PreferencesPanel profile={existing} onSaved={onSaved} />}
        {existing && <VisibilityPanel profile={existing} onSaved={onSaved} />}
        {existing && <PortfolioPanel />}
        </div>

        <aside className="stack sticky">
          <div id="cv">
            <CvPanel profile={existing} onChange={onSaved} />
          </div>
          {existing && <ResumePanel profile={existing} />}
          <ExportDataPanel />
          {existing && <DeleteAccountPanel />}
        </aside>
      </div>
    </div>
  );
}
