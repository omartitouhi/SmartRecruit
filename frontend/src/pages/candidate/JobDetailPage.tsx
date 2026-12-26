import { useState, type CSSProperties } from 'react';
import { Link, useParams } from 'react-router-dom';
import { companiesApi } from '../../api/companies';
import { jobsApi } from '../../api/jobs';
import { ApplyButton } from '../../components/domain/ApplyButton';
import { FirstInterviewAnnouncement } from '../../components/domain/FirstInterviewAnnouncement';
import { JobDescription } from '../../components/domain/JobDescription';
import { BenefitsList } from '../../components/domain/BenefitsList';
import { ContactCard } from '../../components/domain/ContactCard';
import { JobCover } from '../../components/domain/JobCover';
import { JobTags } from '../../components/domain/JobTags';
import { Prerequisites } from '../../components/domain/Prerequisites';
import { RecruitmentTimeline } from '../../components/domain/RecruitmentTimeline';
import { ReportJobForm } from '../../components/domain/ReportJobForm';
import { ShareButton } from '../../components/domain/ShareButton';
import { SaveJobButton } from '../../components/domain/SaveJobButton';
import { ButtonLink } from '../../components/ui/Button';
import { EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { withSource } from '../../lib/applicationSource';
import { companyPath, jobPath, jobsPath, loginPath, type Audience } from '../../lib/audience';
import { applyPath } from '../../lib/careers';
import {
  CATEGORY_LABEL,
  CONTRACT_LABEL,
  deadlineLabel,
  formatDate,
  formatDay,
  formatSalary,
  LEVEL_LABEL,
  pluralize,
  WORK_MODE_LABEL,
} from '../../lib/format';
import { offerBenefits } from '../../lib/offerLists';
import { useFeatureFlag } from '../../lib/featureFlags';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { ApplicationStatus } from '../../types';

/** Fiche d'une offre : tout ce que le candidat doit savoir avant de postuler ; lisible sans compte (FE-JOB-06). */
export function JobDetailPage({ audience = 'candidate' }: { audience?: Audience }) {
  const { jobId = '' } = useParams();
  const job = useAsync(() => jobsApi.get(jobId), [jobId]);
  const companyId = job.data?.companyId;
  // The company presentation is a bonus: the page stays usable if user-service does not answer.
  const company = useAsync(
    () => (companyId ? companiesApi.get(companyId).catch(() => null) : Promise.resolve(null)),
    [companyId],
  );
  const [applied, setApplied] = useState<ApplicationStatus | null>(null);
  const practice = useFeatureFlag('ai-practice');
  useDocumentTitle(job.data?.title ?? 'Offre');

  if (job.error) {
    return (
      <div className="page page--doc">
        {job.error.status === 404 ? (
          <EmptyState title="Offre introuvable" action={<ButtonLink to={jobsPath(audience)}>Retour aux offres</ButtonLink>}>
            Cette offre a peut-être été clôturée ou retirée par l’entreprise.
          </EmptyState>
        ) : (
          <ErrorState error={job.error} onRetry={job.reload} />
        )}
      </div>
    );
  }
  if (job.loading || !job.data) return <PageSkeleton />;

  const offer = job.data;
  const salary = formatSalary(offer.salaryMin, offer.salaryMax);
  const benefits = offerBenefits(offer, company.data);
  const deadline = deadlineLabel(offer.applicationDeadline);
  const companyTo = companyPath(offer.companyId, audience);
  const companyLink = (
    <Link className="text-link" to={companyTo}>
      {offer.companyName ?? 'Voir l’entreprise'}
    </Link>
  );
  return (
    <article className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to={jobsPath(audience)}>Offres</Link>
        <span aria-hidden="true">/</span>
        <Link to={companyTo}>{offer.companyName ?? 'Entreprise'}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{offer.title}</span>
      </nav>

      <JobCover job={offer} bannerUrl={company.data?.bannerUrl} />

      <h1 className="page-head__title reveal">{offer.title}</h1>
      <JobTags tags={offer.tags} audience={audience} />

      <dl className="props props--two reveal" style={{ margin: 'var(--space-5) 0', '--i': 1 } as CSSProperties}>
        <dt>Entreprise</dt>
        <dd>{companyLink}</dd>
        <dt>Lieu</dt>
        <dd>{offer.location}</dd>
        <dt>Contrat</dt>
        <dd>
          <Tag tone="blue">{CONTRACT_LABEL[offer.contractType]}</Tag>
        </dd>
        <dt>Mode de travail</dt>
        <dd>{WORK_MODE_LABEL[offer.workMode ?? 'ON_SITE']}</dd>
        <dt>Niveau</dt>
        <dd>{LEVEL_LABEL[offer.experienceLevel]}</dd>
        <dt>Salaire</dt>
        <dd>{salary ?? <span className="muted">Non communiqué</span>}</dd>
        <dt>Postes</dt>
        <dd>{pluralize(offer.positions ?? 1, 'poste ouvert', 'postes ouverts')}</dd>
        {offer.startDate && (
          <>
            <dt>Prise de poste</dt>
            <dd>{formatDay(offer.startDate)}</dd>
          </>
        )}
        {offer.durationMonths && (
          <>
            <dt>Durée</dt>
            <dd>{offer.durationMonths} mois</dd>
          </>
        )}
        {offer.category && (
          <>
            <dt>Catégorie</dt>
            <dd>{CATEGORY_LABEL[offer.category]}</dd>
          </>
        )}
        <dt>Publiée le</dt>
        <dd>{formatDate(offer.publishedAt)}</dd>
        {offer.applicationDeadline && deadline && (
          <>
            <dt>Candidater avant</dt>
            <dd>
              <span className={deadline.tone === 'grey' ? undefined : 'cell-strong'}>{formatDay(offer.applicationDeadline)}</span>{' '}
              {deadline.tone !== 'grey' && <Tag tone={deadline.tone}>{deadline.label}</Tag>}
            </dd>
          </>
        )}
      </dl>

      <div className="detail-actions" style={{ marginBottom: 'var(--space-6)' }}>
        {audience === 'candidate' && <ApplyButton jobId={offer.id} questions={offer.screeningQuestions} onStatus={setApplied} />}
        {audience === 'visitor' && (
          <>
            <ButtonLink to={applyPath(offer.id)}>Postuler</ButtonLink>
            <Link className="text-link" to={loginPath(jobPath(offer.id))}>
              J’ai déjà un compte
            </Link>
          </>
        )}
        {offer.saved !== null && offer.saved !== undefined && (
          <SaveJobButton jobId={offer.id} saved={offer.saved} onChange={(saved) => job.setData({ ...offer, saved })} />
        )}
        <ShareButton path={withSource(jobPath(offer.id), 'share')} />
        {audience === 'candidate' && <ReportJobForm jobId={offer.id} />}
        {audience === 'candidate' && (
          <Link className="text-link" to={`/candidate/match/${offer.id}`}>
            Voir mon score expliqué
          </Link>
        )}
        {audience === 'candidate' && practice && (
          <Link className="text-link" to={`/candidate/practice/${offer.id}`}>
            M’entraîner à l’entretien
          </Link>
        )}
      </div>

      <JobDescription job={offer} />

      {benefits.items.length > 0 && (
        <section className="detail-section" aria-labelledby="benefits-title">
          <h2 className="section-title" id="benefits-title">
            Avantages
          </h2>
          <BenefitsList items={benefits.items} />
          {benefits.inherited && <p className="muted detail-section__note">Proposés par l’entreprise à toutes ses équipes.</p>}
        </section>
      )}

      {(offer.requiredLanguages?.length || offer.minEducation) && <Prerequisites job={offer} compare={audience === 'candidate'} />}

      {offer.recruitmentSteps && offer.recruitmentSteps.length > 0 && (
        <section className="detail-section" aria-labelledby="steps-title">
          <h2 className="section-title" id="steps-title">
            Étapes du recrutement
          </h2>
          <RecruitmentTimeline steps={offer.recruitmentSteps} status={applied} />
        </section>
      )}

      <FirstInterviewAnnouncement jobId={offer.id} />

      {offer.contactRecruiterId && audience !== 'visitor' && <ContactCard recruiterId={offer.contactRecruiterId} />}

      {company.data && (
        <section className="company-about" aria-labelledby="company-title">
          <h2 className="section-title" id="company-title">
            À propos de {company.data.name}
          </h2>
          <p className="muted">{company.data.sector}</p>
          {company.data.description && <p>{company.data.description}</p>}
          <Link className="text-link" to={companyTo}>
            {`Voir toutes les offres de ${company.data.name}`}
          </Link>
        </section>
      )}
    </article>
  );
}
