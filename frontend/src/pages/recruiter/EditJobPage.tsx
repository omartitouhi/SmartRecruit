import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { jobsApi, type JobSummary } from '../../api/jobs';
import { JobForm } from '../../components/domain/JobForm';
import type { CoverChange } from '../../lib/coverRules';
import type { JobFormValues } from '../../lib/jobForm';
import { editableSteps } from '../../lib/recruitment';
import type { Job } from '../../types';
import { Alert, ErrorState, PageSkeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { HttpError, toUiError } from '../../lib/errors';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { useMyCompany } from '../../lib/useCompany';

const LOCKED = 'Offre clôturée ou retirée : non modifiable.';

const FIELDS: (keyof JobFormValues)[] = [
  'title',
  'missions',
  'profile',
  'offer',
  'requiredSkills',
  'experienceLevel',
  'contractType',
  'location',
  'siteId',
  'workMode',
  'salaryMin',
  'salaryMax',
  'applicationDeadline',
  'positions',
  'requiredLanguages',
  'minEducation',
  'startDate',
  'durationMonths',
  'recruitmentSteps',
  'category',
  'tags',
  'benefits',
];

/**
 * An offer saved before EXT-JOB-01 may lack the new fields: they read as their defaults. Before BE-JOB-17
 * it only had a description (read as the missions); before BE-JOB-18 its skills were mandatory, weight 3.
 */
const toDraft = (job: Job): JobFormValues => ({
  title: job.title,
  missions: job.missions || job.description,
  profile: job.profile ?? null,
  offer: job.offer ?? null,
  requiredSkills: job.requiredSkills.map((s) => ({ ...s, minLevel: s.minLevel ?? null })),
  experienceLevel: job.experienceLevel,
  contractType: job.contractType,
  location: job.location,
  siteId: job.siteId ?? null,
  workMode: job.workMode ?? 'ON_SITE',
  salaryMin: job.salaryMin ?? null,
  salaryMax: job.salaryMax ?? null,
  applicationDeadline: job.applicationDeadline ?? null,
  positions: job.positions ?? 1,
  requiredLanguages: job.requiredLanguages ?? [],
  minEducation: job.minEducation ?? null,
  startDate: job.startDate ?? null,
  durationMonths: job.durationMonths ?? null,
  recruitmentSteps: editableSteps(job.recruitmentSteps),
  category: job.category ?? null,
  tags: job.tags ?? [],
  benefits: job.benefits ?? [],
});

/** Merge patch (API_CONTRACTS.md §2, §7.1): only the fields that differ from the saved offer; null removes an optional one. */
const changes = (saved: JobFormValues, next: JobFormValues) =>
  Object.fromEntries(FIELDS.filter((k) => JSON.stringify(saved[k]) !== JSON.stringify(next[k])).map((k) => [k, next[k]]));

/** Modification d'une offre PUBLISHED ou DRAFT ; une offre CLOSED ou MODERATED n'est plus modifiable. */
export function EditJobPage() {
  useDocumentTitle('Modifier une offre');
  const { jobId = '' } = useParams();
  const loaded = useAsync(() => jobsApi.get(jobId), [jobId]);

  return (
    <div className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/recruiter/jobs">Mes offres</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Modifier l’offre</span>
      </nav>
      {loaded.error ? (
        <ErrorState error={loaded.error} onRetry={loaded.reload} />
      ) : loaded.loading || !loaded.data ? (
        <PageSkeleton />
      ) : (
        <Editor job={loaded.data} />
      )}
    </div>
  );
}

function Editor({ job }: { job: JobSummary }) {
  const notify = useToast();
  const [saved, setSaved] = useState<JobFormValues>(toDraft(job));
  const [coverUrl, setCoverUrl] = useState(job.coverUrl ?? null);
  // The sites are a shortcut for the location: without them it is typed by hand.
  const sites = useMyCompany().data?.sites;
  const [done, setDone] = useState(false);
  // Set by the publication page when the offer was created but its cover could not be sent.
  const { coverError } = (useLocation().state ?? {}) as { coverError?: string };

  if (job.status === 'CLOSED' || job.status === 'MODERATED') {
    return <Alert tone="error">{LOCKED}</Alert>;
  }

  async function save(values: JobFormValues, cover: CoverChange) {
    const patch = changes(saved, values);
    const patched = Object.keys(patch).length > 0;
    if (!patched && !cover) {
      notify('Aucune modification à enregistrer.');
      return;
    }
    try {
      if (patched) setSaved(toDraft(await jobsApi.update(job.id, patch)));
    } catch (err) {
      const ui = toUiError(err);
      // 403: another company's offer; 409: closed or moderated since the page was opened.
      if (ui.status === 403 || ui.status === 409) throw new HttpError(ui.status, LOCKED);
      throw err;
    }
    try {
      if (cover === 'remove') {
        await jobsApi.removeCover(job.id);
        setCoverUrl(null);
      } else if (cover) {
        setCoverUrl((await jobsApi.uploadCover(job.id, cover)).coverUrl ?? null);
      }
    } catch (err) {
      const ui = toUiError(err);
      const failed = cover === 'remove' ? 'l’image n’a pas été retirée' : 'l’image n’a pas été envoyée';
      const message = patched
        ? `Les autres modifications sont enregistrées, mais ${failed} : ${ui.message}`
        : `${failed[0].toUpperCase()}${failed.slice(1)} : ${ui.message}`;
      setDone(false);
      throw new HttpError(ui.status ?? 0, message, { cover: ui.message });
    }
    setDone(true);
    notify('Offre mise à jour.');
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Modifier l’offre</h1>
          <p className="page-head__text">{job.title}</p>
        </div>
      </header>
      {done && (
        <Alert tone="success" action={<Link className="text-link" to="/recruiter/jobs">Retour à Mes offres</Link>}>
          Les modifications sont enregistrées.
        </Alert>
      )}
      <JobForm sites={sites} initial={saved} submitLabel="Enregistrer" cancelTo="/recruiter/jobs" onSubmit={save} coverOf={{ id: job.id, coverUrl }} coverError={coverUrl ? undefined : coverError} />
    </>
  );
}
