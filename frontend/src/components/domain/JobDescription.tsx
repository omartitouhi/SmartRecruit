import type { ReactNode } from 'react';
import { jobSections, SKILL_LEVEL_LABEL } from '../../lib/jobForm';
import type { Job, JobSkill } from '../../types';
import { Tag } from '../ui/Tag';
import type { Tone } from '../../lib/format';

/**
 * FE-JOB-18 / FE-JOB-19 — texte d'une offre sous ses titres (Missions, Profil recherché, Ce que nous
 * offrons) puis compétences obligatoires et souhaitées séparées. Une offre antérieure n'ayant que sa
 * description l'affiche comme missions.
 */
export function JobDescription({ job, skillTone, children }: {
  job: Pick<Job, 'description' | 'requiredSkills'> & Partial<Pick<Job, 'missions' | 'profile' | 'offer'>>;
  /** Couleur d'une compétence (ex. présente ou absente du profil) ; gris par défaut. */
  skillTone?: (skill: JobSkill) => Tone;
  children?: ReactNode;
}) {
  const mandatory = job.requiredSkills.filter((s) => s.mandatory);
  const desired = job.requiredSkills.filter((s) => !s.mandatory);
  return (
    <section className="job-description" aria-labelledby="desc-title">
      <h2 className="section-title" id="desc-title">
        Le poste
      </h2>
      {jobSections(job).map((s) => (
        <div key={s.key}>
          <h3 className="job-description__sub">{s.title}</h3>
          <p className="job-description__text">{s.text}</p>
        </div>
      ))}
      <SkillList title="Compétences obligatoires" skills={mandatory} tone={skillTone} />
      <SkillList title="Compétences souhaitées" skills={desired} tone={skillTone} />
      {children}
    </section>
  );
}

function SkillList({ title, skills, tone }: { title: string; skills: JobSkill[]; tone?: (skill: JobSkill) => Tone }) {
  if (!skills.length) return null;
  return (
    <>
      <h3 className="job-description__sub">{title}</h3>
      <ul className="tag-list" aria-label={title}>
        {skills.map((s) => (
          <li key={s.name}>
            <Tag tone={tone?.(s) ?? 'grey'}>
              {s.name}
              {s.minLevel ? ` · ${SKILL_LEVEL_LABEL[s.minLevel] ?? s.minLevel}` : ''}
            </Tag>
          </li>
        ))}
      </ul>
    </>
  );
}
