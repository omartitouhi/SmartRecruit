import { useState, type FormEvent } from 'react';
import { companiesApi, type SiteRequest } from '../../api/companies';
import { MAX_SITES, SITE_LIMITS, siteIssues, siteLocation } from '../../lib/companyPage';
import { toUiError } from '../../lib/errors';
import type { CompanySite } from '../../types';
import { Button } from '../ui/Button';
import { TextField } from '../ui/Field';
import { Alert } from '../ui/States';
import { useToast } from '../ui/toast';

const EMPTY: SiteRequest = { name: '', address: '', city: '' };

/** FE-COMP-13 — sites de l'entreprise : ajout, modification, suppression ; le formulaire d'offre les propose. */
export function SitesManager({ companyId, sites, onChange }: {
  companyId: string;
  sites: CompanySite[];
  onChange: (sites: CompanySite[]) => void;
}) {
  const notify = useToast();
  /** Id of the site being edited, 'new', or null. */
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(site: SiteRequest) {
    if (editing === 'new') {
      onChange([...sites, await companiesApi.addSite(companyId, site)]);
      notify('Site ajouté.');
    } else if (editing) {
      const updated = await companiesApi.updateSite(companyId, editing, site);
      onChange(sites.map((s) => (s.id === updated.id ? updated : s)));
      notify('Site modifié.');
    }
    setEditing(null);
  }

  async function remove(id: string) {
    setBusy(true);
    setError(null);
    try {
      await companiesApi.deleteSite(companyId, id);
      onChange(sites.filter((s) => s.id !== id));
      notify('Site supprimé.');
    } catch (err) {
      setError(toUiError(err).message); // 409: a published offer uses it
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  }

  return (
    <section className="panel form" aria-labelledby="sites-title">
      <div>
        <h2 className="panel__title" id="sites-title">
          Sites
        </h2>
        <p className="panel__sub">Choisissez-en un dans une offre : son lieu est rempli tout seul.</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {sites.length > 0 && (
        <ul className="sites" aria-label="Sites de l’entreprise">
          {sites.map((site) => (
            <li key={site.id}>
              {editing === site.id ? (
                <SiteForm initial={site} onSave={save} onCancel={() => setEditing(null)} />
              ) : (
                <>
                  <span>
                    <span className="cell-strong">{site.name}</span>
                    <span className="muted"> · {siteLocation(site)}</span>
                  </span>
                  {removing === site.id ? (
                    <span className="confirm-inline">
                      <span>Supprimer ce site ?</span>
                      <Button variant="danger" loading={busy} onClick={() => remove(site.id)}>
                        Oui, supprimer
                      </Button>
                      <Button variant="ghost" disabled={busy} onClick={() => setRemoving(null)}>
                        Annuler
                      </Button>
                    </span>
                  ) : (
                    <span className="row-actions">
                      <Button variant="quiet" aria-label={`Modifier le site ${site.name}`} onClick={() => setEditing(site.id)}>
                        Modifier
                      </Button>
                      <Button variant="quiet" aria-label={`Supprimer le site ${site.name}`} onClick={() => setRemoving(site.id)}>
                        Supprimer
                      </Button>
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing === 'new' ? (
        <SiteForm initial={EMPTY} onSave={save} onCancel={() => setEditing(null)} />
      ) : (
        <span>
          <Button variant="ghost" disabled={sites.length >= MAX_SITES} onClick={() => setEditing('new')}>
            Ajouter un site
          </Button>
        </span>
      )}
    </section>
  );
}

function SiteForm({ initial, onSave, onCancel }: { initial: SiteRequest; onSave: (site: SiteRequest) => Promise<void>; onCancel: () => void }) {
  const [site, setSite] = useState<SiteRequest>({ name: initial.name, address: initial.address, city: initial.city });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = siteIssues(site);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setFormError(null);
    try {
      await onSave(site);
    } catch (err) {
      const ui = toUiError(err);
      setErrors(ui.fieldErrors);
      setFormError(ui.message);
      setSaving(false);
    }
  }

  const field = (key: keyof SiteRequest, label: string, placeholder: string) => (
    <TextField label={label} placeholder={placeholder} value={site[key]} maxLength={SITE_LIMITS[key]} onChange={(e) => setSite({ ...site, [key]: e.target.value })} error={errors[key]} autoFocus={key === 'name'} />
  );
  return (
    <form className="form site-form" onSubmit={submit} noValidate>
      <div className="form-row">
        {field('name', 'Nom du site', 'Siège')}
        {field('address', 'Adresse', 'Rue du Lac Léman')}
        {field('city', 'Ville', 'Tunis')}
      </div>
      {formError && <Alert tone="error">{formError}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={saving}>
          Enregistrer le site
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={saving}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
