import { Link } from 'react-router-dom';
import { jobAssistantApi, type RatedJob } from '../../api/jobAssistant';
import { scoreBand } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { Tag } from '../ui/Tag';

/** FE-JOB-11 : attractivité d'une offre et ce qui l'améliorerait. Rien ne s'affiche si l'IA ne répond pas. */
export function JobAttractiveness({ job }: { job: RatedJob & { id: string; status: string; updatedAt: string } }) {
  const rating = useAsync(() => jobAssistantApi.attractiveness(job).catch(() => null), [job.id, job.updatedAt]).data;
  if (!rating) return null;
  const editable = job.status === 'DRAFT' || job.status === 'PUBLISHED';
  return (
    <details className="attractiveness">
      <summary>
        <Tag tone={scoreBand(rating.score).tone}>Attractivité {rating.score}/100</Tag>
      </summary>
      {rating.suggestions.length ? (
        <ul>
          {rating.suggestions.map((s) => (
            <li key={s.message}>
              {s.message} <span className="muted">+{s.gain}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Cette offre remplit tous les critères.</p>
      )}
      {editable && rating.suggestions.length > 0 && (
        <Link className="text-link" to={`/recruiter/jobs/${job.id}/edit`}>
          Améliorer l’offre
        </Link>
      )}
    </details>
  );
}
