import { useState, type ReactNode } from 'react';

/** Groupe de champs titré d'un long formulaire. */
export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="form-section">
      <h2 className="form-section__title">{title}</h2>
      {children}
    </section>
  );
}

/**
 * Groupe facultatif : replié tant qu'il est vide, avec un résumé de son contenu. Une erreur le rouvre, pour ne
 * jamais cacher le champ à corriger.
 */
export function OptionalSection({ title, summary, invalid = false, children }: {
  title: string;
  /** « 2 langues » ; vide quand rien n'est renseigné. */
  summary: string;
  invalid?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(Boolean(summary));
  return (
    <details className="form-section form-section--optional" open={open || invalid} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="form-section__summary">
        <span className="form-section__title">{title}</span>
        <span className="muted">{summary || 'Facultatif'}</span>
      </summary>
      <div className="form-section__body">{children}</div>
    </details>
  );
}
