import { useState } from 'react';
import { Link } from 'react-router-dom';
import { trackerApi, type TrackedMatch } from '../../api/tracker';
import { toUiError, type UiError } from '../../lib/errors';
import { Button } from '../ui/Button';
import { ScoreBreakdown, ScoreTotal } from '../ui/ScoreBreakdown';
import { Alert } from '../ui/States';
import { Tag } from '../ui/Tag';

/** FE-TRACK-06 : compatibilité du CV avec l'offre, calculée à la demande du candidat, pour lui seul. */
export function TrackedMatchPanel({ id }: { id: string }) {
  const [found, setFound] = useState<TrackedMatch | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  const [loading, setLoading] = useState(false);

  async function compute() {
    setLoading(true);
    setError(null);
    try {
      setFound(await trackerApi.match(id));
    } catch (err) {
      setError(toUiError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel stack" aria-labelledby="tracked-match">
      <h2 className="panel__title" id="tracked-match">
        Votre CV et cette offre
      </h2>
      {found ? (
        <>
          <ScoreTotal score={found.match.score} label="compatibilité avec votre CV" />
          <ScoreBreakdown match={found.match} />
          {found.missingSkills.length > 0 ? (
            <div>
              <p className="muted">Demandées par cette offre et absentes de votre CV :</p>
              <div className="tag-list">
                {found.missingSkills.map((s) => (
                  <Tag key={s} tone="red">
                    {s}
                  </Tag>
                ))}
              </div>
            </div>
          ) : (
            <p className="muted">Votre CV couvre toutes les compétences reconnues dans l’offre.</p>
          )}
        </>
      ) : (
        <>
          <p className="muted">Voyez ce qui correspond et ce qui manque avant de postuler. Le recruteur ne voit pas ce score.</p>
          {error && (
            <Alert tone="error">
              {error.message} {error.status === 422 && <Link to="/candidate/profile">Ouvrir mon profil</Link>}
            </Alert>
          )}
          <div>
            <Button variant="ghost" loading={loading} onClick={() => void compute()}>
              Calculer mon score
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
