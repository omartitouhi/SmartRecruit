import { useState } from 'react';
import { portfolioApi } from '../../api/portfolio';
import { trackerApi, type AdaptedCv, type Tracked } from '../../api/tracker';
import { slugify } from '../../lib/csv';
import { downloadBlob } from '../../lib/download';
import { RESUME_TEMPLATES } from '../../lib/portfolio';
import { useAction } from '../../lib/useAction';
import type { ResumeTemplate } from '../../types';
import { Button } from '../ui/Button';
import { SelectField, TextAreaField, TextField } from '../ui/Field';
import { Alert } from '../ui/States';
import { Tag } from '../ui/Tag';
import { useToast } from '../ui/toast';

/** FE-TRACK-10 : CV du profil présenté pour l'offre. L'IA propose le titre, le profil et l'ordre des compétences ; le parcours ne change pas. */
export function TrackedCv({ tracked, onChange }: { tracked: Tracked; onChange: (tracked: Tracked) => void }) {
  const notify = useToast();
  const { id, adaptedCv: saved } = tracked;
  const [cv, setCv] = useState<AdaptedCv | null>(saved);
  const [missing, setMissing] = useState<string[]>([]);
  /** Compétences décochées, gardées à l'écran pour pouvoir les remettre. */
  const [hidden, setHidden] = useState<string[]>([]);
  const { busy, error, run } = useAction();
  const changed = JSON.stringify(cv) !== JSON.stringify(saved);

  const propose = () =>
    run('propose', async () => {
      const { missingSkills, headline, about, skills } = await trackerApi.adaptCv(id);
      setCv({ template: cv?.template ?? 'classique', headline, about, skills });
      setMissing(missingSkills);
      setHidden([]);
    });

  const file = async (shown: AdaptedCv) => new File([await portfolioApi.adaptedResume(shown)], `cv-${slugify(tracked.company ?? tracked.title)}.pdf`, { type: 'application/pdf' });

  function toggle(skill: string) {
    const off = cv!.skills.includes(skill);
    setCv({ ...cv!, skills: off ? cv!.skills.filter((s) => s !== skill) : [...cv!.skills, skill] });
    setHidden(off ? [...hidden, skill] : hidden.filter((s) => s !== skill));
  }

  return (
    <section className="panel form" aria-labelledby="tracked-cv">
      <h2 className="panel__title" id="tracked-cv">
        CV pour cette offre
      </h2>
      {!cv && <p className="muted">L’IA met en avant ce que l’offre demande. Vos expériences et votre formation restent celles de votre profil.</p>}
      {cv && (
        <>
          <TextField label="Titre du CV" maxLength={200} value={cv.headline ?? ''} onChange={(e) => setCv({ ...cv, headline: e.target.value || null })} />
          <TextAreaField label="Profil" rows={5} maxLength={2000} value={cv.about ?? ''} onChange={(e) => setCv({ ...cv, about: e.target.value || null })} />
          <fieldset className="tracked-cv__skills">
            <legend className="field__label">Compétences affichées, dans cet ordre</legend>
            <div className="check-row">
              {[...cv.skills, ...hidden].map((skill) => (
                <label key={skill} className="check">
                  <input type="checkbox" checked={cv.skills.includes(skill)} onChange={() => toggle(skill)} /> <span translate="no">{skill}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <SelectField label="Modèle" options={RESUME_TEMPLATES} value={cv.template} onChange={(e) => setCv({ ...cv, template: e.target.value as ResumeTemplate })} />
        </>
      )}
      {missing.length > 0 && (
        <div>
          <p>Demandées par l’offre et absentes de votre profil. Ajoutez-les à votre profil seulement si vous les avez :</p>
          <div className="tag-list">
            {missing.map((s) => (
              <Tag key={s} tone="yellow">{s}</Tag>
            ))}
          </div>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        {cv && changed && (
          <Button loading={busy === 'save'} disabled={busy !== null} onClick={() => void run('save', async () => onChange(await trackerApi.saveCv(id, cv)))}>
            Enregistrer ce CV
          </Button>
        )}
        <Button variant="ghost" loading={busy === 'propose'} disabled={busy !== null}
          onClick={() => {
            if (!cv || window.confirm('Remplacer ce CV par une nouvelle proposition ?')) void propose();
          }}>
          {cv ? 'Proposer à nouveau' : 'Adapter mon CV'}
        </Button>
        {cv && (
          <>
            <Button variant="ghost" loading={busy === 'download'} disabled={busy !== null}
              onClick={() => void run('download', async () => {
                const pdf = await file(cv);
                downloadBlob(pdf.name, pdf);
              })}>
              Télécharger le PDF
            </Button>
            <Button variant="quiet" loading={busy === 'keep'} disabled={busy !== null}
              onClick={() => void run('keep', async () => {
                onChange(await trackerApi.addDocument(id, 'CV', await file(cv)));
                notify('CV ajouté aux documents envoyés.');
              })}>
              Garder comme envoyé
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
