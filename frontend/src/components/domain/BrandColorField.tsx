import { accessibleBrand, isHexColor } from '../../lib/brandColor';
import { Button } from '../ui/Button';
import { FieldShell } from '../ui/Field';

/** FE-COMP-11 — couleur de marque : sélecteur, code hexadécimal, et rendu réel une fois le contraste ajusté. */
export function BrandColorField({ value, onChange, error }: { value: string; onChange: (value: string) => void; error?: string }) {
  const valid = isHexColor(value);
  const brand = valid ? accessibleBrand(value) : null;
  const adjusted = brand && brand.fill !== value.toLowerCase();
  const hint = adjusted
    ? 'Un texte blanc serait peu lisible sur cette couleur : elle est assombrie sur les boutons, comme dans l’aperçu.'
    : 'Facultative. Appliquée aux boutons et aux liens de votre page.';
  return (
    <FieldShell label="Couleur de marque" hint={hint} error={error}>
      {({ id, describedBy, invalid }) => (
        <span className="brand-field">
          <input type="color" className="brand-field__picker" aria-label="Choisir la couleur de marque" value={valid ? value : '#0071e3'} onChange={(e) => onChange(e.target.value)} />
          <input id={id} className="input" placeholder="#1a73e8" value={value} maxLength={7} aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value.trim())} />
          {brand && (
            <span className="brand-field__preview" style={{ background: brand.fill }}>
              Aperçu
            </span>
          )}
          {value && (
            <Button variant="quiet" aria-label="Retirer la couleur de marque" onClick={() => onChange('')}>
              Retirer
            </Button>
          )}
        </span>
      )}
    </FieldShell>
  );
}
