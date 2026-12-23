import { useEffect, useState } from 'react';
import { portfolioApi } from '../../../api/portfolio';
import { Button } from '../../../components/ui/Button';
import { SelectField } from '../../../components/ui/Field';
import { Alert } from '../../../components/ui/States';
import { slugify } from '../../../lib/csv';
import { downloadBlob } from '../../../lib/download';
import { toUiError } from '../../../lib/errors';
import type { CandidateProfile, ResumeTemplate } from '../../../types';

const TEMPLATES: { value: ResumeTemplate; label: string }[] = [
  { value: 'classique', label: 'Classique' },
  { value: 'moderne', label: 'Moderne' },
  { value: 'compact', label: 'Compact' },
];

/** FE-USER-08 : aperçu du CV tiré du profil, dans chaque modèle, puis téléchargement. */
export function ResumePanel({ profile }: { profile: CandidateProfile }) {
  const [template, setTemplate] = useState<ResumeTemplate>('classique');
  const [preview, setPreview] = useState<{ blob: Blob; url: string; template: ResumeTemplate } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview.url);
  }, [preview]);

  async function generate(chosen: ResumeTemplate) {
    setTemplate(chosen);
    setLoading(true);
    setError(null);
    try {
      const blob = await portfolioApi.resume(chosen);
      setPreview({ blob, url: URL.createObjectURL(blob), template: chosen });
    } catch (err) {
      if (preview) setTemplate(preview.template); // the PDF still shown and downloaded
      setError(toUiError(err).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="resume-title">
      <h2 className="panel__title" id="resume-title">
        Générer mon CV
      </h2>
      <p className="panel__sub" style={{ marginBottom: 16 }}>
        Un PDF mis en page à partir de votre profil enregistré.
      </p>
      <div className="stack">
        {preview && (
          <>
            <SelectField label="Modèle" value={template} disabled={loading} onChange={(e) => void generate(e.target.value as ResumeTemplate)} options={TEMPLATES} />
            <iframe className="upload__preview" src={preview.url} title={`Aperçu du CV, modèle ${preview.template}`} />
          </>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <div className="detail-actions">
          <Button variant="ghost" loading={loading} onClick={() => generate(template)}>
            {preview ? 'Actualiser' : 'Générer mon CV'}
          </Button>
          {preview && (
            <Button disabled={loading} onClick={() => downloadBlob(`cv-${slugify(`${profile.firstName} ${profile.lastName}`)}.pdf`, preview.blob)}>
              Télécharger
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
