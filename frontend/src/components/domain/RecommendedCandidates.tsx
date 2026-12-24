import { Link } from 'react-router-dom';
import { sourcingApi } from '../../api/talents';
import { useAsync } from '../../lib/useAsync';
import type { Job } from '../../types';
import { ScoreChip } from '../ui/ScoreBreakdown';
import { EmptyState, ErrorState, SkeletonRows } from '../ui/States';
import { Tag } from '../ui/Tag';
import { CandidateAvatar } from './CandidateAvatar';
import { InviteButton } from './InviteButton';

/** FE-REC-04 : candidats de la CVthèque les plus compatibles avec l'offre, à inviter. */
export function RecommendedCandidates({ job }: { job: Job }) {
  const candidates = useAsync(() => sourcingApi.recommended(job.id), [job.id]);

  if (candidates.error) return <ErrorState error={candidates.error} onRetry={candidates.reload} />;
  if (!candidates.data) {
    return (
      <div className="panel">
        <SkeletonRows rows={5} />
      </div>
    );
  }
  if (!candidates.data.length) {
    return (
      <EmptyState title="Aucun candidat à recommander">
        Les candidats apparaissent ici dès qu’ils rendent leur profil visible et déposent un CV.
      </EmptyState>
    );
  }
  return (
    <div className="panel panel--flush">
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Candidat·e</th>
              <th>Score</th>
              <th>Compétences correspondantes</th>
              <th>
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {candidates.data.map(({ candidate, score, matchedSkills, explanation, invited }) => {
              const name = `${candidate.firstName} ${candidate.lastName}`;
              return (
                <tr key={candidate.id}>
                  <td>
                    <span className="candidate-cell">
                      <CandidateAvatar candidate={{ ...candidate, deleted: false }} />
                      <span>
                        <Link className="text-link" to={`/recruiter/talents?id=${candidate.id}`} aria-label={`Voir le profil de ${name}`}>
                          {name}
                        </Link>
                        <span className="candidate-cell__headline muted">{candidate.headline ?? candidate.location}</span>
                      </span>
                    </span>
                  </td>
                  <td>
                    <ScoreChip score={score} />
                  </td>
                  <td>
                    <span className="tag-list">
                      {matchedSkills.map((skill) => (
                        <Tag key={skill}>{skill}</Tag>
                      ))}
                    </span>
                    <div className="muted">{explanation}</div>
                  </td>
                  <td className="row-actions">
                    {job.status === 'PUBLISHED' && <InviteButton jobId={job.id} candidateId={candidate.id} name={name} invited={invited} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
