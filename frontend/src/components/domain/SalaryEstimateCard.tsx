import { jobAssistantApi } from '../../api/jobAssistant';
import { formatInt, LEVEL_LABEL, pluralize } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import type { CandidateProfile, Experience, ExperienceLevel } from '../../types';

const YEAR = 365.25 * 86400000;

/** Mêmes seuils qu'ai-service : 2, 5 et 8 ans. */
function levelOf(experiences: Experience[]): ExperienceLevel {
  const years = experiences.reduce((sum, e) => sum + Math.max(0, (e.endDate ? Date.parse(e.endDate) : Date.now()) - Date.parse(e.startDate)), 0) / YEAR;
  return years < 2 ? 'JUNIOR' : years < 5 ? 'INTERMEDIATE' : years < 8 ? 'SENIOR' : 'LEAD';
}

/** FE-JOB-13 : fourchette du marché pour le profil, avec sa source. Rien sans compétence ni réponse de l'IA. */
export function SalaryEstimateCard({ profile }: { profile: CandidateProfile }) {
  const experienceLevel = levelOf(profile.experiences);
  const skills = profile.skills.map((s) => s.name).slice(0, 50);
  const estimate = useAsync(
    () => (skills.length ? jobAssistantApi.estimateSalary({ skills, city: profile.location, experienceLevel }).catch(() => null) : Promise.resolve(null)),
    [profile.id, profile.updatedAt],
  ).data;
  if (!estimate) return null;
  return (
    <section className="panel" aria-labelledby="salary-title" style={{ marginTop: 'var(--space-5)' }}>
      <h2 className="panel__title" id="salary-title">
        Salaire du marché
      </h2>
      {estimate.sufficient ? (
        <>
          <p>
            Entre <strong>{formatInt(estimate.low!)}</strong> et <strong>{formatInt(estimate.high!)} TND</strong> brut par mois, médiane {formatInt(estimate.median!)} TND.
          </p>
          <p className="muted">
            D’après {pluralize(estimate.offersUsed, 'offre')} SmartRecruit de niveau {LEVEL_LABEL[experienceLevel].toLowerCase()}
            {estimate.sameCity ? ' dans votre ville' : ', toutes villes confondues'}. Une indication, pas un engagement.
          </p>
        </>
      ) : (
        <p className="muted">Pas assez d’offres comparables avec un salaire affiché pour estimer une fourchette fiable.</p>
      )}
    </section>
  );
}
