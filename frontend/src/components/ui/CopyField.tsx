import { useRef } from 'react';
import { Button } from './Button';
import { FieldShell } from './Field';
import { useToast } from './toast';

/** Texte prêt à copier, sélectionné quand le presse-papiers n'est pas accessible. */
export function CopyField({ label, value, hint, multiline }: { label: string; value: string; hint?: string; multiline?: boolean }) {
  const notify = useToast();
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      notify('Copié.');
    } catch {
      field.current?.select();
    }
  }

  return (
    <FieldShell label={label} hint={hint}>
      {({ id, describedBy }) => {
        const props = { id, ref: field, value, readOnly: true, 'aria-describedby': describedBy, spellCheck: false };
        return (
          <span className="copy-field">
            {multiline ? <textarea className="textarea" rows={3} {...props} /> : <input className="input" {...props} />}
            <Button variant="ghost" onClick={copy} aria-label={`Copier : ${label}`}>
              Copier
            </Button>
          </span>
        );
      }}
    </FieldShell>
  );
}
