import { ActionError } from './ActionError';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { toUiError, type UiError } from '../../lib/errors';
import { CATEGORY_LABEL, CONTRACT_LABEL, EDUCATION_LABEL, isoDay, LEVEL_LABEL, pluralize, WORK_MODE_LABEL } from '../../lib/format';
import { EMPTY_JOB, hasDuration, toFormState, toFormValues, validateJobForm, type JobFormState, type JobFormValues } from '../../lib/jobForm';
import type { CoverChange } from '../../lib/coverRules';
import { MAX_BENEFITS, MAX_TAGS } from '../../lib/offerLists';
import { siteLocation } from '../../lib/companyPage';
import type { CompanySite, ContractType, EducationLevel, ExperienceLevel, Job, JobCategory, WorkMode } from '../../types';
import { Button, ButtonLink } from '../ui/Button';
import { SelectField, TextAreaField, TextField } from '../ui/Field';
import { TagInput } from '../ui/TagInput';
import { jobAssistantApi } from '../../api/jobAssistant';
import { BiasWarnings, type FieldBias } from './BiasWarnings';
import { ScreeningQuestionsEditor } from './ScreeningQuestionsEditor';
import { BenefitsEditor } from './BenefitsEditor';
import { CoverField } from './CoverField';
import { FormSection, OptionalSection } from './FormSection';
import { JobLanguagesEditor } from './JobLanguagesEditor';
import { SkillsEditor } from './SkillsEditor';
import { StepsEditor } from './StepsEditor';

interface Props {
  /** Defaults to an empty publication form. */
  initial?: JobFormValues;
  submitLabel: string;
  cancelTo: string;
  /** A rejection is shown as a form message plus the `fieldErrors` of a 400, under their field. */
  onSubmit(values: JobFormValues, cover: CoverChange): Promise<void>;
  /** Sites of the company (FE-COMP-13): choosing one fills the location. */
  sites?: CompanySite[];
  /** The saved offer and its cover; absent when publishing a new one. */
  coverOf?: Pick<Job, 'id' | 'coverUrl'>;
  /** Members of the company, to choose the contact of the offer (FE-JOB-19). */
  team?: { id: string; name: string }[];
  /** False once the offer is online: its publication date is behind it. */
  schedulable?: boolean;
  /** Cover of a just created offer that could not be sent. */
  coverError?: string;
}

/** Error of a list field, or the first one on its items (`requiredSkills[0].weight`…), shown under its editor. */
const listError = (errors: Record<string, string>, name: string) =>
  errors[name] ?? Object.entries(errors).find(([field]) => field.startsWith(`${name}[`))?.[1];

const TEXTS = [
  { key: 'title', label: 'Intitulé' },
  { key: 'missions', label: 'Missions' },
  { key: 'profile', label: 'Profil recherché' },
  { key: 'offer', label: 'Ce que nous offrons' },
] as const;
const textsOf = (form: JobFormState) => JSON.stringify(TEXTS.map(({ key }) => form[key]));

const toOptions = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

/** The job offer form shared by the publication and the edit pages (validation, server errors, saving state). */
export function JobForm({ initial = EMPTY_JOB, submitLabel, cancelTo, onSubmit, sites = [], team = [], schedulable = true, coverOf, coverError }: Props) {
  const [form, setForm] = useState<JobFormState>(() => toFormState(initial));
  const [errors, setErrors] = useState<Record<string, string>>(coverError ? { cover: coverError } : {});
  const [cover, setCover] = useState<CoverChange>(null);
  const [formError, setFormError] = useState<string | UiError | null>(null);
  const [saving, setSaving] = useState(false);
  const [bias, setBias] = useState<FieldBias[] | null>(null);
  const [assistant, setAssistant] = useState<'draft' | 'bias' | null>(null);
  /** The texts whose warnings are on screen: publishing them again goes ahead (FE-JOB-10). */
  const checked = useRef(textsOf(toFormState(initial)));

  const formRef = useRef<HTMLFormElement>(null);
  const set = (patch: Partial<JobFormState>) => setForm((f) => ({ ...f, ...patch }));

  // The form is long: a refused submission brings the first field to correct into view.
  useEffect(() => {
    if (Object.keys(errors).length) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  const site = sites.find((s) => s.id === form.siteId);

  function chooseSite(id: string) {
    const chosen = sites.find((s) => s.id === id);
    set(chosen ? { siteId: chosen.id, location: siteLocation(chosen) } : { siteId: null });
    setErrors(({ siteId: _site, location: _location, ...others }) => others);
  }

  async function findBias() {
    checked.current = textsOf(form);
    const found = await Promise.all(
      TEXTS.filter(({ key }) => form[key].trim()).map(async ({ key, label }) =>
        (await jobAssistantApi.bias(form[key])).map((finding) => ({ label, text: form[key], finding })),
      ),
    );
    return found.flat();
  }

  async function checkOffer() {
    setAssistant('bias');
    setFormError(null);
    try {
      setBias(await findBias());
    } catch (err) {
      setFormError(toUiError(err).message);
    } finally {
      setAssistant(null);
    }
  }

  /** FE-JOB-07: a draft to rewrite; never replaces a text without asking. */
  async function generate() {
    const missing = {
      ...(form.title.trim().length < 3 ? { title: 'Indiquez d’abord l’intitulé du poste.' } : {}),
      ...(form.requiredSkills.length ? {} : { requiredSkills: 'Ajoutez d’abord les compétences demandées.' }),
    };
    setErrors(missing);
    if (Object.keys(missing).length) return;
    if ((form.missions.trim() || form.profile.trim()) && !window.confirm('Remplacer les missions et le profil recherché par un brouillon ?')) return;
    setAssistant('draft');
    setFormError(null);
    try {
      const { title, experienceLevel, contractType, location } = form;
      const draft = await jobAssistantApi.draft({
        title,
        experienceLevel,
        contractType,
        location: location.trim() || null,
        skills: form.requiredSkills.map((s) => s.name),
      });
      set({ missions: draft.missions, profile: draft.profile });
    } catch (err) {
      setFormError(toUiError(err).message);
    } finally {
      setAssistant(null);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = validateJobForm(form, initial.applicationDeadline, undefined, toFormState(initial).publishAt);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      // New texts with a risky wording: shown once, then the recruiter decides. No answer from the AI: go on.
      if (checked.current !== textsOf(form)) {
        const warnings = await findBias().catch(() => []);
        if (warnings.length) {
          setBias(warnings);
          return;
        }
        setBias(null);
      }
      await onSubmit(toFormValues(form), cover);
      setCover(null);
    } catch (err) {
      const ui = toUiError(err);
      setErrors(ui.fieldErrors);
      setFormError(ui);
    } finally {
      setSaving(false);
    }
  }

  const languagesError = listError(errors, 'requiredLanguages');
  const prerequisitesSummary = [
    form.requiredLanguages.length ? pluralize(form.requiredLanguages.length, 'langue') : '',
    form.minEducation ? EDUCATION_LABEL[form.minEducation] : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <form ref={formRef} className="panel form job-form" onSubmit={submit} noValidate>
      <FormSection title="Le poste">
        <TextField label="Intitulé du poste" placeholder="Développeur·se backend Java" value={form.title} onChange={(e) => set({ title: e.target.value })} error={errors.title} maxLength={255} />
        {sites.length > 0 && (
          <SelectField
            label="Site"
            placeholder="Autre lieu, à saisir"
            value={site?.id ?? ''}
            onChange={(e) => chooseSite(e.target.value)}
            options={sites.map((s) => ({ value: s.id, label: `${s.name} (${s.city})` }))}
            error={errors.siteId}
          />
        )}
        <div className="form-row">
          <TextField
            label="Lieu"
            placeholder="Tunis, Les Berges du Lac"
            value={form.location}
            onChange={(e) => set({ location: e.target.value, siteId: null })}
            readOnly={Boolean(site)}
            hint={site ? 'Rempli d’après le site choisi.' : undefined}
            error={errors.location}
            maxLength={255}
          />
          <SelectField
            label="Mode de travail"
            value={form.workMode}
            onChange={(e) => set({ workMode: e.target.value as WorkMode })}
            options={toOptions(WORK_MODE_LABEL)}
            error={errors.workMode}
          />
        </div>
        <div className="form-row">
          <SelectField
            label="Contrat"
            value={form.contractType}
            onChange={(e) => set({ contractType: e.target.value as ContractType })}
            options={toOptions(CONTRACT_LABEL)}
          />
          <SelectField
            label="Niveau"
            value={form.experienceLevel}
            onChange={(e) => set({ experienceLevel: e.target.value as ExperienceLevel })}
            options={toOptions(LEVEL_LABEL)}
          />
        </div>
      </FormSection>

      <FormSection title="Informations pratiques">
        <div className="form-row">
          <TextField
            label="Nombre de postes"
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            value={form.positions}
            onChange={(e) => set({ positions: e.target.value })}
            error={errors.positions}
          />
          <TextField
            label="Date de début"
            type="date"
            value={form.startDate}
            onChange={(e) => set({ startDate: e.target.value })}
            hint="Facultative."
            error={errors.startDate}
          />
          {hasDuration(form.contractType) && (
            <TextField
              label="Durée (mois)"
              type="number"
              inputMode="numeric"
              min={1}
              max={60}
              value={form.durationMonths}
              onChange={(e) => set({ durationMonths: e.target.value })}
              hint="Facultative, 60 au maximum."
              error={errors.durationMonths}
            />
          )}
          <TextField
            label="Date limite de candidature"
            type="date"
            min={form.applicationDeadline && form.applicationDeadline === initial.applicationDeadline ? undefined : isoDay()}
            value={form.applicationDeadline}
            onChange={(e) => set({ applicationDeadline: e.target.value })}
            hint="Facultative. Clôture automatique le lendemain."
            error={errors.applicationDeadline}
          />
        </div>
        <div className="form-row">
          <TextField
            label="Salaire minimum (TND brut / mois)"
            type="number"
            inputMode="numeric"
            min={0}
            step={100}
            value={form.salaryMin}
            placeholder="2 500"
            onChange={(e) => set({ salaryMin: e.target.value })}
            hint="Facultatif. Un salaire affiché attire plus de candidatures."
            error={errors.salaryMin}
          />
          <TextField
            label="Salaire maximum (TND brut / mois)"
            type="number"
            inputMode="numeric"
            min={0}
            step={100}
            value={form.salaryMax}
            placeholder="3 500"
            onChange={(e) => set({ salaryMax: e.target.value })}
            error={errors.salaryMax}
          />
        </div>
      </FormSection>

      <FormSection title="Description">
        <div className="detail-actions">
          <Button variant="ghost" loading={assistant === 'draft'} disabled={assistant !== null || saving} onClick={generate}>
            Générer la description
          </Button>
          <span className="field__hint">Un brouillon à partir de l’intitulé, du niveau et des compétences, à relire avant de publier.</span>
        </div>
        <TextAreaField
          label="Missions"
          rows={6}
          value={form.missions}
          maxLength={20000}
          onChange={(e) => set({ missions: e.target.value })}
          hint="Ce que la personne fera au quotidien, l’équipe, les projets."
          error={errors.missions ?? errors.description}
        />
        <div className="form-row">
          <TextAreaField
            label="Profil recherché"
            rows={5}
            value={form.profile}
            maxLength={20000}
            onChange={(e) => set({ profile: e.target.value })}
            hint="Facultatif. Expérience, qualités attendues."
            error={errors.profile}
          />
          <TextAreaField
            label="Ce que nous offrons"
            rows={5}
            value={form.offer}
            maxLength={20000}
            onChange={(e) => set({ offer: e.target.value })}
            hint="Facultatif. Projets, évolution, cadre de travail."
            error={errors.offer}
          />
        </div>
      </FormSection>

      <FormSection title="Critères du score">
        <SkillsEditor values={form.requiredSkills} onChange={(v) => set({ requiredSkills: v })} error={listError(errors, 'requiredSkills')} />
      </FormSection>

      <OptionalSection title="Langues et formation" summary={prerequisitesSummary} invalid={Boolean(languagesError || errors.minEducation)}>
        <JobLanguagesEditor values={form.requiredLanguages} onChange={(v) => set({ requiredLanguages: v })} error={languagesError} />
        <SelectField
          label="Formation minimum"
          placeholder="Aucune exigence"
          value={form.minEducation}
          onChange={(e) => set({ minEducation: e.target.value as EducationLevel | '' })}
          options={toOptions(EDUCATION_LABEL)}
          error={errors.minEducation}
        />
      </OptionalSection>

      <OptionalSection
        title="Catégorie et mots-clés"
        summary={[form.category ? CATEGORY_LABEL[form.category] : '', form.tags.length ? pluralize(form.tags.length, 'mot-clé', 'mots-clés') : '']
          .filter(Boolean)
          .join(' · ')}
        invalid={Boolean(errors.category || listError(errors, 'tags'))}
      >
        <div className="form-row">
          <SelectField
            label="Catégorie"
            placeholder="Non précisée"
            value={form.category}
            onChange={(e) => set({ category: e.target.value as JobCategory | '' })}
            options={toOptions(CATEGORY_LABEL)}
            error={errors.category}
          />
          <TagInput
            label="Mots-clés"
            values={form.tags}
            onChange={(tags) => set({ tags })}
            max={MAX_TAGS}
            placeholder="fintech, startup…"
            hint={`${MAX_TAGS} au maximum. Entrée ou virgule pour ajouter ; les candidats peuvent filtrer dessus.`}
            error={listError(errors, 'tags')}
          />
        </div>
      </OptionalSection>

      <OptionalSection
        title="Étapes du recrutement"
        summary={form.recruitmentSteps.length ? pluralize(form.recruitmentSteps.length, 'étape') : ''}
        invalid={Boolean(listError(errors, 'recruitmentSteps'))}
      >
        <StepsEditor values={form.recruitmentSteps} onChange={(v) => set({ recruitmentSteps: v })} errors={errors} />
      </OptionalSection>

      <OptionalSection
        title="Questions de présélection"
        summary={form.screeningQuestions.length ? pluralize(form.screeningQuestions.length, 'question') : ''}
        invalid={Boolean(listError(errors, 'screeningQuestions'))}
      >
        <ScreeningQuestionsEditor values={form.screeningQuestions} onChange={(v) => set({ screeningQuestions: v })} errors={errors} />
      </OptionalSection>

      <OptionalSection
        title="Avantages"
        summary={form.benefits.length ? pluralize(form.benefits.length, 'avantage') : ''}
        invalid={Boolean(listError(errors, 'benefits'))}
      >
        <BenefitsEditor
          values={form.benefits}
          onChange={(benefits) => set({ benefits })}
          hint={`Propres à cette offre, ${MAX_BENEFITS} au maximum. Sans précision, ceux de l’entreprise sont affichés.`}
          error={listError(errors, 'benefits')}
        />
      </OptionalSection>

      <FormSection title="Sélection">
        <label className="check">
          <input type="checkbox" checked={form.anonymous} onChange={(e) => set({ anonymous: e.target.checked })} />
          Recrutement anonyme
        </label>
        <p className="field__hint">
          Nom, coordonnées, photo, formation et CV des nouveaux candidats restent masqués jusqu’à l’entretien.
        </p>
      </FormSection>

      {(schedulable || team.length > 1) && (
        <FormSection title="Publication">
          <div className="form-row">
            {schedulable && (
              <TextField
                label="Publier le"
                type="datetime-local"
                value={form.publishAt}
                onChange={(e) => set({ publishAt: e.target.value })}
                hint="Facultatif. Sans date, l’offre est publiée tout de suite."
                error={errors.publishAt}
              />
            )}
            {team.length > 1 && (
              <SelectField
                label="Contact du candidat"
                placeholder="Moi"
                value={form.contactRecruiterId ?? ''}
                onChange={(e) => set({ contactRecruiterId: e.target.value || null })}
                options={team.map((m) => ({ value: m.id, label: m.name }))}
                hint="Affiché sur l’offre et prévenu des candidatures."
                error={errors.contactRecruiterId}
              />
            )}
          </div>
        </FormSection>
      )}

      <OptionalSection title="Couverture" summary={cover instanceof File || (coverOf?.coverUrl && !cover) ? '1 image' : ''} invalid={Boolean(errors.cover)}>
        <CoverField
          job={coverOf}
          change={cover}
          onChange={setCover}
          error={errors.cover}
          onError={(message) =>
            setErrors(({ cover: _previous, ...others }) => (message ? { ...others, cover: message } : others))
          }
        />
      </OptionalSection>

      {bias && <BiasWarnings findings={bias} />}
      {formError && <ActionError error={formError} />}
      <div className="detail-actions">
        <Button type="submit" size="lg" loading={saving}>
          {bias?.length && checked.current === textsOf(form) ? `${submitLabel} quand même` : submitLabel}
        </Button>
        <Button variant="ghost" size="lg" loading={assistant === 'bias'} disabled={assistant !== null || saving} onClick={checkOffer}>
          Vérifier l’offre
        </Button>
        <ButtonLink to={cancelTo} variant="ghost" size="lg">
          Annuler
        </ButtonLink>
      </div>
    </form>
  );
}
