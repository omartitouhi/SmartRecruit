import { useState, type FormEvent } from 'react';
import { recruitersApi, type RecruiterProfileRequest } from '../../api/recruiters';
import { useAuth } from '../../auth/context';
import { Button } from '../../components/ui/Button';
import { TextAreaField, TextField } from '../../components/ui/Field';
import { Avatar } from '../../components/ui/Avatar';
import { RecruiterSettingsForm } from '../../components/domain/RecruiterSettingsForm';
import { CalendarConnections } from '../../components/domain/CalendarConnections';
import { Alert, ErrorState, PageSkeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { formatDate } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { RecruiterProfile } from '../../types';

const URL_RE = /^https?:\/\/\S+$/;
const LINKEDIN_RE = /^https?:\/\/([a-z0-9-]+\.)*linkedin\.com(\/\S*)?$/i;
const PHONE_RE = /^\+?[0-9 .()-]{6,20}$/;

/** Erreurs de saisie, avec les clés des fieldErrors de user-service. */
function validateRecruiterProfile(form: RecruiterProfileRequest) {
  const e: Record<string, string> = {};
  if (!form.firstName.trim()) e.firstName = 'Le prénom est obligatoire.';
  if (!form.lastName.trim()) e.lastName = 'Le nom est obligatoire.';
  if (form.photoUrl?.trim() && !URL_RE.test(form.photoUrl.trim())) e.photoUrl = 'Une adresse commençant par https://.';
  if (form.phone?.trim() && !PHONE_RE.test(form.phone.trim())) e.phone = 'Format attendu : +216 71 960 412.';
  if (form.linkedinUrl?.trim() && !LINKEDIN_RE.test(form.linkedinUrl.trim())) {
    e.linkedinUrl = 'Une adresse linkedin.com, par exemple https://www.linkedin.com/in/votre-nom.';
  }
  return e;
}

const toForm = (p: RecruiterProfile | null): RecruiterProfileRequest => ({
  firstName: p?.firstName ?? '',
  lastName: p?.lastName ?? '',
  photoUrl: p?.photoUrl ?? '',
  jobTitle: p?.jobTitle ?? '',
  phone: p?.phone ?? '',
  linkedinUrl: p?.linkedinUrl ?? '',
  bio: p?.bio ?? '',
});

const orNull = (value: string | null) => value?.trim() || null;

/** FE-COMP-08 : profil personnel du recruteur, montré à l'équipe et aux candidats (sans le téléphone). */
export function RecruiterProfilePage() {
  useDocumentTitle('Mon profil');
  const profile = useAsync(
    () => recruitersApi.getMyProfile().catch((e) => (toUiError(e).status === 404 ? null : Promise.reject(e))),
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
  return <RecruiterProfileForm existing={profile.data ?? null} onSaved={profile.setData} />;
}

function RecruiterProfileForm({ existing, onSaved }: { existing: RecruiterProfile | null; onSaved: (p: RecruiterProfile) => void }) {
  const notify = useToast();
  const { account } = useAuth();
  const [form, setForm] = useState<RecruiterProfileRequest>(() => toForm(existing));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof RecruiterProfileRequest>(key: K, value: RecruiterProfileRequest[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const found = validateRecruiterProfile(form);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      const saved = await recruitersApi.saveMyProfile({
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        photoUrl: orNull(form.photoUrl),
        jobTitle: orNull(form.jobTitle),
        phone: orNull(form.phone),
        linkedinUrl: orNull(form.linkedinUrl),
        bio: orNull(form.bio),
      });
      onSaved(saved);
      notify(existing ? 'Profil enregistré.' : 'Profil créé : votre équipe le voit désormais.');
    } catch (err) {
      const ui = toUiError(err);
      setErrors(ui.fieldErrors);
      setFormError(ui.message);
    } finally {
      setSaving(false);
    }
  }

  const displayName = `${form.firstName} ${form.lastName}`.trim() || account?.email || '?';
  const photoUrl = form.photoUrl?.trim() && URL_RE.test(form.photoUrl.trim()) ? form.photoUrl.trim() : null;

  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Mon profil</h1>
          <p className="page-head__text">
            Votre équipe voit ces informations ; les candidats aussi, sauf votre téléphone.
          </p>
        </div>
        {existing && <p className="muted">Mis à jour le {formatDate(existing.updatedAt)}</p>}
      </header>

      {!existing && (
        <div style={{ marginBottom: 'var(--space-5)' }}>
          <Alert tone="info" title="Profil à compléter">
            Ajoutez au moins votre prénom et votre nom : vos collègues vous reconnaîtront dans l’équipe.
          </Alert>
        </div>
      )}

      <form className="panel form" onSubmit={onSubmit} noValidate aria-label="Profil recruteur">
        {formError && <Alert tone="error">{formError}</Alert>}
        <div className="member">
          <Avatar name={displayName} photoUrl={photoUrl} size="lg" />
          <div className="member__who" style={{ flex: 1 }}>
            <TextField
              label="Photo (URL)"
              type="url"
              placeholder="https://…/photo.jpg"
              value={form.photoUrl ?? ''}
              onChange={(e) => set('photoUrl', e.target.value)}
              hint="Lien public vers une image carrée. Sans photo, vos initiales s’affichent."
              error={errors.photoUrl}
              maxLength={500}
            />
          </div>
        </div>
        <div className="form-row">
          <TextField label="Prénom" autoComplete="given-name" value={form.firstName} onChange={(e) => set('firstName', e.target.value)} error={errors.firstName} maxLength={100} required />
          <TextField label="Nom" autoComplete="family-name" value={form.lastName} onChange={(e) => set('lastName', e.target.value)} error={errors.lastName} maxLength={100} required />
        </div>
        <div className="form-row">
          <TextField label="Fonction" placeholder="Responsable recrutement" value={form.jobTitle ?? ''} onChange={(e) => set('jobTitle', e.target.value)} error={errors.jobTitle} maxLength={100} />
          <TextField
            label="Téléphone"
            type="tel"
            autoComplete="tel"
            placeholder="+216 71 960 412"
            value={form.phone ?? ''}
            onChange={(e) => set('phone', e.target.value)}
            hint="Jamais montré aux candidats."
            error={errors.phone}
          />
        </div>
        <TextField
          label="LinkedIn"
          type="url"
          placeholder="https://www.linkedin.com/in/votre-nom"
          value={form.linkedinUrl ?? ''}
          onChange={(e) => set('linkedinUrl', e.target.value)}
          error={errors.linkedinUrl}
          maxLength={300}
        />
        <TextAreaField
          label="Présentation"
          rows={4}
          value={form.bio ?? ''}
          onChange={(e) => set('bio', e.target.value)}
          maxLength={2000}
          hint="Votre rôle, les postes que vous recrutez, comment se passe un entretien avec vous."
          error={errors.bio}
        />
        <div className="detail-actions">
          <Button type="submit" loading={saving}>
            {existing ? 'Enregistrer' : 'Créer mon profil'}
          </Button>
        </div>
      </form>

      <RecruiterSettingsForm />
      <CalendarConnections />
    </div>
  );
}
