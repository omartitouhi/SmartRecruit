import { useState, type FormEvent } from 'react';
import { companiesApi } from '../../api/companies';
import { careersPath, feedPath, SLUG_MAX, slugIssue, widgetSnippet } from '../../lib/careers';
import { toUiError } from '../../lib/errors';
import type { Company } from '../../types';
import { Button, ButtonLink } from '../ui/Button';
import { CopyField } from '../ui/CopyField';
import { TextField } from '../ui/Field';
import { useToast } from '../ui/toast';

/** FE-COMP-17 — adresse du site carrières, code du widget et flux XML des offres. */
export function CareerSitePanel({ company, onSaved }: { company: Company; onSaved: (company: Company) => void }) {
  const notify = useToast();
  const current = company.slug ?? '';
  const [slug, setSlug] = useState(current);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const issue = slugIssue(slug);
    setError(issue);
    if (issue || slug === current) return;
    setSaving(true);
    try {
      onSaved(await companiesApi.update(company.id, { slug }));
      notify('Adresse du site carrières enregistrée.');
    } catch (err) {
      const ui = toUiError(err);
      setError(ui.fieldErrors.slug ?? ui.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel form" aria-labelledby="career-site-title">
      <div className="career-panel__head">
        <h2 className="panel__title" id="career-site-title">
          Site carrières
        </h2>
        {current && (
          <ButtonLink to={careersPath(current)} variant="ghost" target="_blank">
            Ouvrir le site
          </ButtonLink>
        )}
      </div>
      <p className="muted">Votre page, à vos couleurs, avec toutes vos offres publiées. Elle s’ouvre sans compte.</p>
      <form className="career-panel__address" onSubmit={save} noValidate>
        <TextField
          label="Fin de l’adresse"
          value={slug}
          maxLength={SLUG_MAX}
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => {
            setSlug(e.target.value.toLowerCase());
            setError(undefined);
          }}
          hint={`${location.origin}${careersPath(slug || '…')}. L’ancienne adresse cesse de fonctionner si vous la changez.`}
          error={error}
        />
        <Button type="submit" variant="ghost" loading={saving} disabled={slug === current}>
          Changer l’adresse
        </Button>
      </form>
      {current && (
        <>
          <CopyField label="Lien à partager" value={`${location.origin}${careersPath(current)}`} />
          <CopyField
            label="Offres sur votre propre site"
            value={widgetSnippet(current)}
            hint="Collez ce code dans une page de votre site : la liste de vos offres s’y affiche et reste à jour."
            multiline
          />
          <CopyField
            label="Flux XML pour les sites d’emploi"
            value={`${location.origin}${feedPath(company.id)}`}
            hint="À donner aux sites d’emploi qui importent les offres automatiquement."
          />
        </>
      )}
    </section>
  );
}
