import { useState, type FormEvent } from 'react';
import { portfolioApi } from '../../../api/portfolio';
import { ShareButton } from '../../../components/domain/ShareButton';
import { Button } from '../../../components/ui/Button';
import { TextAreaField, TextField } from '../../../components/ui/Field';
import { Alert, ErrorState, SkeletonRows } from '../../../components/ui/States';
import { TagInput } from '../../../components/ui/TagInput';
import { useToast } from '../../../components/ui/toast';
import { toUiError } from '../../../lib/errors';
import { MAX_PROJECTS, portfolioIssues, SECTION_LABEL } from '../../../lib/portfolio';
import { useAsync } from '../../../lib/useAsync';
import type { Portfolio, PortfolioProject, PortfolioSection } from '../../../types';

/** FE-USER-07 : projets, liens, adresse et contenu de la page publique. */
export function PortfolioPanel() {
  const saved = useAsync(() => portfolioApi.mine(), []);
  return (
    <section className="panel form" id="portfolio" aria-labelledby="portfolio-title">
      <h2 className="panel__title" id="portfolio-title">
        Portfolio
      </h2>
      <p className="panel__sub">Une page à partager avec vos projets. Votre email et votre téléphone n’y figurent jamais.</p>
      {saved.error ? (
        <ErrorState error={saved.error} onRetry={saved.reload} />
      ) : !saved.data ? (
        <SkeletonRows rows={3} />
      ) : (
        <Editor saved={saved.data} onSaved={saved.setData} />
      )}
    </section>
  );
}

function Editor({ saved, onSaved }: { saved: Portfolio; onSaved: (p: Portfolio) => void }) {
  const notify = useToast();
  const [form, setForm] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<Portfolio>) => setForm((f) => ({ ...f, ...patch }));
  const setProject = (index: number, patch: Partial<PortfolioProject>) =>
    set({ projects: form.projects.map((p, i) => (i === index ? { ...p, ...patch } : p)) });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const issues = portfolioIssues(form);
    setErrors(issues);
    setFormError(null);
    if (Object.keys(issues).length) return;
    setSaving(true);
    try {
      const result = await portfolioApi.save({
        ...form,
        githubUrl: form.githubUrl?.trim() || null,
        linkedinUrl: form.linkedinUrl?.trim() || null,
        websiteUrl: form.websiteUrl?.trim() || null,
        projects: form.projects.map((p) => ({ ...p, title: p.title.trim(), description: p.description?.trim() || null, url: p.url?.trim() || null })),
      });
      setForm(result);
      onSaved(result);
      notify(result.published ? 'Portfolio en ligne.' : 'Portfolio enregistré, non publié.');
    } catch (err) {
      const ui = toUiError(err);
      setErrors(ui.fieldErrors);
      setFormError(ui.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="form" onSubmit={onSubmit} noValidate>
      <TextField
        label="Adresse de la page"
        value={form.slug}
        maxLength={40}
        onChange={(e) => set({ slug: e.target.value.toLowerCase() })}
        hint={`${location.origin}/p/${form.slug}`}
        error={errors.slug}
      />
      <div className="form-row">
        <TextField label="GitHub" type="url" placeholder="https://github.com/…" maxLength={300} value={form.githubUrl ?? ''} onChange={(e) => set({ githubUrl: e.target.value })} error={errors.githubUrl} />
        <TextField label="LinkedIn" type="url" placeholder="https://www.linkedin.com/in/…" maxLength={300} value={form.linkedinUrl ?? ''} onChange={(e) => set({ linkedinUrl: e.target.value })} error={errors.linkedinUrl} />
      </div>
      <TextField label="Site personnel" type="url" placeholder="https://" maxLength={300} value={form.websiteUrl ?? ''} onChange={(e) => set({ websiteUrl: e.target.value })} error={errors.websiteUrl} />

      {form.projects.map((p, i) => (
        <fieldset key={i} className="panel form">
          <legend className="cell-strong">Projet {i + 1}</legend>
          <TextField label="Titre" maxLength={120} value={p.title} onChange={(e) => setProject(i, { title: e.target.value })} error={errors[`projects[${i}].title`]} />
          <TextAreaField label="Description" rows={3} maxLength={1000} value={p.description ?? ''} onChange={(e) => setProject(i, { description: e.target.value })} />
          <TextField label="Lien" type="url" placeholder="https://" maxLength={300} value={p.url ?? ''} onChange={(e) => setProject(i, { url: e.target.value })} error={errors[`projects[${i}].url`]} />
          <TagInput label="Technologies" values={p.technologies} onChange={(technologies) => setProject(i, { technologies })} max={15} placeholder="Java, React…" />
          <Button variant="quiet" onClick={() => set({ projects: form.projects.filter((_, j) => j !== i) })}>
            Retirer ce projet
          </Button>
        </fieldset>
      ))}
      {form.projects.length < MAX_PROJECTS && (
        <Button variant="ghost" onClick={() => set({ projects: [...form.projects, { title: '', description: null, url: null, technologies: [] }] })}>
          Ajouter un projet
        </Button>
      )}

      <fieldset>
        <legend className="field__label">Repris de votre profil</legend>
        {(Object.keys(SECTION_LABEL) as PortfolioSection[]).map((section) => (
          <label key={section} className="check">
            <input
              type="checkbox"
              checked={form.sections.includes(section)}
              onChange={(e) => set({ sections: e.target.checked ? [...form.sections, section] : form.sections.filter((s) => s !== section) })}
            />{' '}
            {SECTION_LABEL[section]}
          </label>
        ))}
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={form.published} onChange={(e) => set({ published: e.target.checked })} /> Portfolio public : toute personne qui a le lien peut le lire
      </label>
      {formError && <Alert tone="error">{formError}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={saving}>
          Enregistrer le portfolio
        </Button>
        {saved.published && <ShareButton path={`/p/${saved.slug}`} />}
      </div>
    </form>
  );
}
