import { useEffect, useId, useRef, useState } from 'react';
import { useJobCover } from '../../lib/cover';
import { COVER_TYPES, coverIssue, type CoverChange } from '../../lib/coverRules';
import type { Job } from '../../types';
import { Button } from '../ui/Button';
import { CoverImage } from '../ui/CoverImage';

/** FE-JOB-24 — choix de l'image de couverture ; elle n'est envoyée (ou retirée) qu'à l'enregistrement de l'offre. */
export function CoverField({ job, change, onChange, error, onError }: {
  /** Offre enregistrée ; absente à la création. */
  job?: Pick<Job, 'id' | 'coverUrl'>;
  change: CoverChange;
  onChange: (change: CoverChange) => void;
  error?: string;
  onError: (message: string | undefined) => void;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const saved = useJobCover(job ?? { id: '', coverUrl: null });
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  const file = change instanceof File ? change : null;

  useEffect(() => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPreview({ file, url: String(reader.result) });
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file]);

  const hasSaved = Boolean(job?.coverUrl);
  const shown = file ? (preview?.file === file ? preview.url : null) : change === 'remove' ? null : saved.url;

  function pick(picked: File | undefined) {
    if (inputRef.current) inputRef.current.value = ''; // the same file can be picked again
    if (!picked) return;
    const issue = coverIssue(picked);
    onError(issue);
    if (!issue) onChange(picked);
  }

  function reset(next: CoverChange) {
    onError(undefined);
    onChange(next);
  }

  return (
    <div className="field cover-field">
      <label className="field__label" htmlFor={id}>
        Image de couverture
      </label>
      <CoverImage sources={[shown]} className="cover--small" />
      <input
        ref={inputRef}
        id={id}
        type="file"
        className="input cover-field__input"
        accept={COVER_TYPES.join(',')}
        aria-describedby={`${id}-help`}
        aria-invalid={error ? true : undefined}
        onChange={(e) => pick(e.target.files?.[0])}
      />
      <span className={error ? 'field__error' : 'field__hint'} id={`${id}-help`} role={error ? 'alert' : undefined}>
        {error ??
          (file
            ? `« ${file.name} » sera envoyée à l’enregistrement.`
            : change === 'remove'
              ? 'L’image sera retirée à l’enregistrement.'
              : 'PNG, JPEG ou WebP, 2 Mo au maximum. Sans image, la bannière de l’entreprise est affichée.')}
      </span>
      {(change || hasSaved) && (
        <span>
          {change ? (
            <Button variant="quiet" onClick={() => reset(null)}>
              {file ? 'Ne pas envoyer cette image' : 'Garder l’image'}
            </Button>
          ) : (
            <Button variant="quiet" onClick={() => reset('remove')}>
              Retirer l’image
            </Button>
          )}
        </span>
      )}
    </div>
  );
}
