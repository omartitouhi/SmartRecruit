import { CATEGORY_LABEL, CONTRACT_LABEL, formatSalary, LEVEL_LABEL, WORK_MODE_LABEL } from '../../lib/format';
import type { ContractType, ExperienceLevel, JobCategory, WorkMode } from '../../types';
import { Tag } from '../ui/Tag';

/** « Carthage Fret · Tunis » suivi du contrat, du niveau, du mode de travail et du salaire quand ils sont connus. */
export function JobMeta({ companyName, location, contractType, experienceLevel, workMode, salaryMin, salaryMax, category }: {
  /** Absent dans l'espace de l'entreprise elle-même. */
  companyName?: string | null;
  location: string;
  contractType: ContractType;
  experienceLevel: ExperienceLevel;
  workMode?: WorkMode;
  salaryMin?: number | null;
  salaryMax?: number | null;
  category?: JobCategory | null;
}) {
  const salary = formatSalary(salaryMin, salaryMax);
  return (
    <div className="job-meta">
      <span>
        {companyName !== undefined && `${companyName ?? 'Entreprise'} · `}
        {location}
      </span>
      <span className="job-meta__tags">
        <Tag tone="blue">{CONTRACT_LABEL[contractType]}</Tag>
        <Tag>{LEVEL_LABEL[experienceLevel]}</Tag>
        {workMode && workMode !== 'ON_SITE' && <Tag>{WORK_MODE_LABEL[workMode]}</Tag>}
        {category && <Tag>{CATEGORY_LABEL[category]}</Tag>}
      </span>
      {salary && <span className="job-meta__salary">{salary}</span>}
    </div>
  );
}
