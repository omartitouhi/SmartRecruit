import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { JobSummary } from '../../api/jobs';
import { jobPath, type Audience } from '../../lib/audience';
import { withSource, type SourceParam } from '../../lib/applicationSource';
import { deadlineLabel, formatDateShort } from '../../lib/format';
import { Tag } from '../ui/Tag';
import { JobMeta } from './JobMeta';
import { JobTags } from './JobTags';
import { SaveJobButton } from './SaveJobButton';

/** Offres publiées, une ligne chacune, avec leurs mots-clés. */
export function JobList({ jobs, audience, companyName, search, source }: {
  jobs: JobSummary[];
  audience: Audience;
  /** Utilisé quand l'offre ne porte pas le nom de son entreprise. */
  companyName?: string;
  /** Filtres gardés par les liens des mots-clés. */
  search?: URLSearchParams;
  /** Origine gardée avec la candidature (FE-DASH-05). */
  source?: SourceParam;
}) {
  return (
    <ul className="job-list panel panel--flush">
      {jobs.map((job) => (
        <li key={job.id} className="job-list__item">
          <Link to={source ? withSource(jobPath(job.id, audience), source) : jobPath(job.id, audience)} className="job-row">
            <JobRow job={job} companyName={job.companyName ?? companyName ?? null} />
          </Link>
          {job.saved !== null && job.saved !== undefined && <SaveJobButton jobId={job.id} saved={job.saved} title={job.title} compact />}
          <JobTags tags={job.tags} search={search} audience={audience} />
        </li>
      ))}
    </ul>
  );
}

/** Contenu du lien vers une offre ; `companyName` absent quand la page ne montre qu'une entreprise. */
export function JobRow({ job, companyName, action = 'Voir l’offre' }: { job: JobSummary; companyName?: string | null; action?: ReactNode }) {
  const deadline = deadlineLabel(job.applicationDeadline);
  return (
    <>
      <span className="job-row__main">
        <span className="job-row__title">{job.title}</span>
        <JobMeta
          companyName={companyName}
          location={job.location}
          contractType={job.contractType}
          experienceLevel={job.experienceLevel}
          workMode={job.workMode}
          salaryMin={job.salaryMin}
          salaryMax={job.salaryMax}
          category={job.category}
        />
      </span>
      <span className="job-row__side">
        <span className="muted">Publiée le {formatDateShort(job.publishedAt)}</span>
        {deadline && deadline.tone !== 'grey' && <Tag tone={deadline.tone}>{deadline.label}</Tag>}
        <span className="job-row__cta">{action}</span>
      </span>
    </>
  );
}
