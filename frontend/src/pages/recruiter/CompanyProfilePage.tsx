import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { companiesApi, type CompanyRequest } from '../../api/companies';
import { BenefitsEditor } from '../../components/domain/BenefitsEditor';
import { BrandColorField } from '../../components/domain/BrandColorField';
import { CareerSitePanel } from '../../components/domain/CareerSitePanel';
import { FormSection, OptionalSection } from '../../components/domain/FormSection';
import { PhotoManager } from '../../components/domain/PhotoManager';
import { SitesManager } from '../../components/domain/SitesManager';
import { TestimonialsEditor } from '../../components/domain/TestimonialsEditor';
import { Button, ButtonLink } from '../../components/ui/Button';
import { CoverImage } from '../../components/ui/CoverImage';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { Alert, ErrorState, PageSkeleton } from '../../components/ui/States';
import { TagInput } from '../../components/ui/TagInput';
import { useToast } from '../../components/ui/toast';
import { companyPath } from '../../lib/audience';
import { COMPANY_SIZE_LABEL, companyPageIssues, FOUNDED_MIN, MAX_TECHNOLOGIES, MAX_VALUES, NETWORK_LABEL, NETWORKS, TAGLINE_MAX } from '../../lib/companyPage';
import { toUiError } from '../../lib/errors';
import { pluralize } from '../../lib/format';
import { BENEFIT_MAX, isImageUrl, listIssue, MAX_BENEFITS } from '../../lib/offerLists';
import { useDocumentTitle } from '../../lib/useAsync';
import { useMyCompany } from '../../lib/useCompany';
import type { Company, CompanySize, SocialNetwork } from '../../types';

/** FE-COMP-01 : créer l'entreprise (puis retour au tableau de bord) ou modifier celle qui existe, champs pré-remplis. */
export function CompanyProfilePage() {
  useDocumentTitle('Mon entreprise');
  const [params] = useSearchParams();
  const company = useMyCompany();

  if (company.error) {
    return (
      <div className="page page--doc">
        <ErrorState error={company.error} onRetry={company.reload} />
      </div>
    );
  }
  if (company.loading) return <PageSkeleton />;

  const existing = company.data ?? null;
  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">{existing ? 'Mon entreprise' : 'Votre entreprise'}</h1>
          <p className="page-head__text">
            {existing
              ? 'Ces informations apparaissent sur chacune de vos offres.'
              : 'Présentez votre entreprise avant de publier votre première offre. Les candidats la verront sur chaque offre.'}
          </p>
        </div>
        {existing && (
          <div className="detail-actions">
            <ButtonLink to={companyPath(existing.id)} variant="ghost">
              Voir ma page
            </ButtonLink>
            <ButtonLink to="/recruiter/team" variant="ghost">
              Gérer l’équipe
            </ButtonLink>
          </div>
        )}
      </header>
      {!existing && params.get('welcome') && (
        <div style={{ marginBottom: 'var(--space-5)' }}>
          <Alert tone="info" title="Bienvenue sur SmartRecruit">
            Deux étapes : votre entreprise, puis votre première offre.
          </Alert>
        </div>
      )}
      <div className="stack company-editor">
        <CompanyForm initial={existing} onSaved={company.setData} />
        {existing && (
          <>
            <CareerSitePanel company={existing} onSaved={company.setData} />
            <PhotoManager
              companyId={existing.id}
              photos={existing.photos ?? []}
              onChange={(photos) => company.setData((c) => ({ ...(c ?? existing), photos }))}
            />
            <SitesManager
              companyId={existing.id}
              sites={existing.sites ?? []}
              onChange={(sites) => company.setData((c) => ({ ...(c ?? existing), sites }))}
            />
          </>
        )}
      </div>
    </div>
  );
}

/** Values as typed: empty texts, and a year that may not be a number yet. */
const toForm = (company: Company | null) => ({
  name: company?.name ?? '',
  sector: company?.sector ?? '',
  description: company?.description ?? '',
  benefits: company?.benefits ?? [],
  bannerUrl: company?.bannerUrl ?? '',
  tagline: company?.tagline ?? '',
  brandColor: company?.brandColor ?? '',
  size: (company?.size ?? '') as CompanySize | '',
  foundedYear: company?.foundedYear ? String(company.foundedYear) : '',
  website: company?.website ?? '',
  socialLinks: { ...company?.socialLinks } as Partial<Record<SocialNetwork, string>>,
  videoUrl: company?.videoUrl ?? '',
  values: company?.values ?? [],
  testimonials: company?.testimonials ?? [],
  technologies: company?.technologies ?? [],
});
type CompanyFormState = ReturnType<typeof toForm>;

const toRequest = (form: CompanyFormState): CompanyRequest => ({
  ...form,
  bannerUrl: form.bannerUrl.trim() || null,
  tagline: form.tagline.trim() || null,
  brandColor: form.brandColor || null,
  size: form.size || null,
  foundedYear: form.foundedYear.trim() ? Number(form.foundedYear) : null,
  website: form.website.trim() || null,
  videoUrl: form.videoUrl.trim() || null,
  socialLinks: Object.fromEntries(NETWORKS.flatMap((n) => (form.socialLinks[n]?.trim() ? [[n, form.socialLinks[n]?.trim()]] : []))),
});

const has = (errors: Record<string, string>, ...fields: string[]) =>
  Object.keys(errors).some((key) => fields.some((f) => key === f || key.startsWith(`${f}.`) || key.startsWith(`${f}[`)));
/** Error of a list, or the first one on its items (`benefits[3]`). */
const listError = (errors: Record<string, string>, name: string) =>
  errors[name] ?? Object.entries(errors).find(([field]) => field.startsWith(`${name}[`))?.[1];

function CompanyForm({ initial, onSaved }: { initial: Company | null; onSaved: (company: Company) => void }) {
  const notify = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState(() => toForm(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const set = (patch: Partial<CompanyFormState>) => setForm((f) => ({ ...f, ...patch }));

  // The form is long: a refused submission brings the first field to correct into view.
  useEffect(() => {
    if (Object.keys(errors).length) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const request = toRequest(form);
    const found: Record<string, string> = companyPageIssues(request);
    if (!form.name.trim()) found.name = 'Le nom est obligatoire.';
    if (!form.sector.trim()) found.sector = 'Le secteur est obligatoire.';
    if (request.bannerUrl && !isImageUrl(request.bannerUrl)) found.bannerUrl = 'L’adresse doit commencer par http:// ou https://.';
    const issue = listIssue(form.benefits, MAX_BENEFITS, BENEFIT_MAX);
    if (issue) found.benefits = issue;
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      const saved = await (initial ? companiesApi.update(initial.id, request) : companiesApi.create(request));
      onSaved(saved);
      setForm(toForm(saved)); // the technologies come back under their catalogue name
      notify('Entreprise enregistrée.');
      if (!initial) navigate('/recruiter');
    } catch (err) {
      const ui = toUiError(err);
      setErrors(ui.fieldErrors);
      setFormError(ui.message);
    } finally {
      setSaving(false);
    }
  }

  const facts = [form.size && COMPANY_SIZE_LABEL[form.size], form.foundedYear && `depuis ${form.foundedYear}`].filter(Boolean).join(' · ');
  const links = NETWORKS.filter((n) => form.socialLinks[n]?.trim()).length + (form.website.trim() ? 1 : 0);

  return (
    <form ref={formRef} className="panel form" onSubmit={onSubmit} noValidate>
      <FormSection title="Présentation">
        <div className="form-row">
          <TextField label="Nom de l’entreprise" value={form.name} onChange={(e) => set({ name: e.target.value })} error={errors.name} maxLength={150} required />
          <TextField label="Secteur" placeholder="Transport et logistique" value={form.sector} onChange={(e) => set({ sector: e.target.value })} error={errors.sector} maxLength={100} required />
        </div>
        <TextField
          label="Slogan"
          placeholder="Le fret, suivi de bout en bout."
          value={form.tagline}
          onChange={(e) => set({ tagline: e.target.value })}
          maxLength={TAGLINE_MAX}
          hint={`Facultatif, ${TAGLINE_MAX} caractères au maximum.`}
          error={errors.tagline}
        />
        <TextAreaField
          label="Présentation"
          rows={5}
          value={form.description}
          onChange={(e) => set({ description: e.target.value })}
          maxLength={5000}
          hint="Ce que fait l’entreprise, où elle se trouve, comment l’équipe travaille."
          error={errors.description}
        />
        <BenefitsEditor
          values={form.benefits}
          onChange={(benefits) => set({ benefits })}
          hint="Affichés sur votre page et sur vos offres qui n’en précisent pas. 20 au maximum."
          error={listError(errors, 'benefits')}
        />
      </FormSection>

      <FormSection title="Image de marque">
        <TextField
          label="Adresse de la bannière"
          type="url"
          inputMode="url"
          placeholder="https://…"
          value={form.bannerUrl}
          onChange={(e) => set({ bannerUrl: e.target.value })}
          maxLength={500}
          hint="Facultative. Image large affichée en haut de votre page et de vos offres sans couverture."
          error={errors.bannerUrl}
        />
        {form.bannerUrl && isImageUrl(form.bannerUrl) && <CoverImage sources={[form.bannerUrl]} className="cover--small" />}
        <BrandColorField value={form.brandColor} onChange={(brandColor) => set({ brandColor })} error={errors.brandColor} />
      </FormSection>

      <OptionalSection title="En bref" summary={facts} invalid={has(errors, 'size', 'foundedYear')}>
        <div className="form-row">
          <SelectField
            label="Effectif"
            placeholder="Non précisé"
            value={form.size}
            onChange={(e) => set({ size: e.target.value as CompanySize | '' })}
            options={Object.entries(COMPANY_SIZE_LABEL).map(([value, label]) => ({ value, label }))}
            error={errors.size}
          />
          <TextField
            label="Année de création"
            type="number"
            inputMode="numeric"
            min={FOUNDED_MIN}
            value={form.foundedYear}
            onChange={(e) => set({ foundedYear: e.target.value })}
            error={errors.foundedYear}
          />
        </div>
      </OptionalSection>

      <OptionalSection title="Site et réseaux" summary={links ? pluralize(links, 'lien') : ''} invalid={has(errors, 'website', 'socialLinks')}>
        <TextField label="Site web" type="url" inputMode="url" placeholder="https://…" value={form.website} maxLength={300} onChange={(e) => set({ website: e.target.value })} error={errors.website} />
        <div className="form-row">
          {NETWORKS.map((n) => (
            <TextField
              key={n}
              label={NETWORK_LABEL[n]}
              type="url"
              inputMode="url"
              placeholder="https://…"
              value={form.socialLinks[n] ?? ''}
              maxLength={300}
              onChange={(e) => set({ socialLinks: { ...form.socialLinks, [n]: e.target.value } })}
              error={errors[`socialLinks.${n}`]}
            />
          ))}
        </div>
        {errors.socialLinks && (
          <span className="field__error" role="alert">
            {errors.socialLinks}
          </span>
        )}
      </OptionalSection>

      <OptionalSection title="Stack technique" summary={form.technologies.length ? pluralize(form.technologies.length, 'technologie') : ''} invalid={has(errors, 'technologies')}>
        <TagInput
          label="Technologies"
          values={form.technologies}
          onChange={(technologies) => set({ technologies })}
          max={MAX_TECHNOLOGIES}
          placeholder="Java, React…"
          hint={`${MAX_TECHNOLOGIES} au maximum. Les candidats voient celles qu’ils connaissent déjà.`}
          error={listError(errors, 'technologies')}
        />
      </OptionalSection>

      <OptionalSection
        title="Vie de l’entreprise"
        summary={[
          form.values.length ? pluralize(form.values.length, 'valeur') : '',
          form.testimonials.length ? pluralize(form.testimonials.length, 'témoignage') : '',
          form.videoUrl ? 'vidéo' : '',
        ]
          .filter(Boolean)
          .join(' · ')}
        invalid={has(errors, 'values', 'testimonials', 'videoUrl')}
      >
        <TagInput
          label="Valeurs"
          values={form.values}
          onChange={(values) => set({ values })}
          max={MAX_VALUES}
          placeholder="Apprendre chaque semaine"
          hint={`${MAX_VALUES} au maximum. Entrée pour ajouter.`}
          error={listError(errors, 'values')}
        />
        <TextField
          label="Vidéo de présentation"
          type="url"
          inputMode="url"
          placeholder="https://www.youtube.com/watch?v=…"
          value={form.videoUrl}
          maxLength={300}
          onChange={(e) => set({ videoUrl: e.target.value })}
          hint="Adresse YouTube ou Vimeo."
          error={errors.videoUrl}
        />
        <TestimonialsEditor values={form.testimonials} onChange={(testimonials) => set({ testimonials })} errors={errors} />
      </OptionalSection>

      {formError && <Alert tone="error">{formError}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={saving}>
          {initial ? 'Enregistrer' : 'Créer mon entreprise'}
        </Button>
      </div>
    </form>
  );
}
