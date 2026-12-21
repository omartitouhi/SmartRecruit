import { Button } from '../../../components/ui/Button';
import { TextField } from '../../../components/ui/Field';
import { Tag } from '../../../components/ui/Tag';
import { EMPTY_CERTIFICATION, isExpired, isHttpsLink, MAX_CERTIFICATIONS } from '../../../lib/profile';
import type { Certification } from '../../../types';

/** FE-USER-11 — certifications du profil, enregistrées avec le reste du formulaire. */
export function CertificationsEditor({ items, onChange, errors }: {
  items: Certification[];
  onChange: (items: Certification[]) => void;
  errors: Record<string, string>;
}) {
  const update = (i: number, patch: Partial<Certification>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <section className="panel form" aria-labelledby="certifications-title">
      <div className="panel__head" style={{ marginBottom: 0 }}>
        <h2 className="panel__title" id="certifications-title">
          Certifications
        </h2>
        <Button variant="ghost" disabled={items.length >= MAX_CERTIFICATIONS} onClick={() => onChange([...items, { ...EMPTY_CERTIFICATION }])}>
          Ajouter une certification
        </Button>
      </div>
      {items.length === 0 && <p className="muted">Aucune certification. Ajoutez celles que vos recruteurs peuvent vérifier.</p>}
      {items.map((x, i) => (
        <fieldset className="repeat" key={i}>
          <legend className="visually-hidden">Certification {i + 1}</legend>
          <div className="form-row">
            <TextField label="Nom de la certification" placeholder="Oracle Certified Professional Java" maxLength={150} value={x.name} onChange={(e) => update(i, { name: e.target.value })} error={errors[`certifications[${i}].name`]} />
            <TextField label="Organisme" placeholder="Oracle" maxLength={150} value={x.issuer} onChange={(e) => update(i, { issuer: e.target.value })} error={errors[`certifications[${i}].issuer`]} />
          </div>
          <div className="form-row">
            <TextField label="Obtenue le" type="date" value={x.issuedAt} onChange={(e) => update(i, { issuedAt: e.target.value })} error={errors[`certifications[${i}].issuedAt`]} />
            <TextField
              label="Expire le (facultatif)"
              type="date"
              value={x.expiresAt ?? ''}
              onChange={(e) => update(i, { expiresAt: e.target.value || null })}
              hint={isExpired(x.expiresAt) ? <Tag tone="yellow">Expirée</Tag> : undefined}
              error={errors[`certifications[${i}].expiresAt`] ?? errors[`certifications[${i}].expiryAfterIssue`]}
            />
          </div>
          <TextField
            label="Lien de vérification (facultatif)"
            type="url"
            placeholder="https://…"
            maxLength={500}
            value={x.credentialUrl ?? ''}
            onChange={(e) => update(i, { credentialUrl: e.target.value.trim() || null })}
            hint={
              x.credentialUrl && isHttpsLink(x.credentialUrl) ? (
                <a className="text-link" href={x.credentialUrl} target="_blank" rel="noopener noreferrer">
                  Ouvrir le lien dans un nouvel onglet
                </a>
              ) : undefined
            }
            error={errors[`certifications[${i}].credentialUrl`]}
          />
          <div>
            <Button variant="quiet" onClick={() => onChange(items.filter((_, j) => j !== i))}>
              Retirer cette certification
            </Button>
          </div>
        </fieldset>
      ))}
    </section>
  );
}
