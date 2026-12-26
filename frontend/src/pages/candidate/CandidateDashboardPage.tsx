import { Link } from 'react-router-dom';
import { applicationsApi } from '../../api/applications';
import { candidatesApi } from '../../api/candidates';
import { jobsApi } from '../../api/jobs';
import { StatTile } from '../../components/charts/StatTile';
import { CompletenessCard } from '../../components/domain/CompletenessCard';
import { SalaryEstimateCard } from '../../components/domain/SalaryEstimateCard';
import { JobMeta } from '../../components/domain/JobMeta';
import { StatusBreakdown } from '../../components/domain/StatusBreakdown';
import { ButtonLink } from '../../components/ui/Button';
import { ScoreChip } from '../../components/ui/ScoreBreakdown';
import { Alert, EmptyState, ErrorState, Skeleton, SkeletonRows } from '../../components/ui/States';
import { toUiError } from '../../lib/errors';
import { formatDateTimeLong, formatDuration, formatInt, formatScore, INTERVIEW_MODE_LABEL } from '../../lib/format';
import { canJoinRoom, interviewState, isLink, roomPath } from '../../lib/interview';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { FUNNEL_STATUSES, type Application, type ApplicationsByStatus, type Interview } from '../../types';

const ACTIVE: Application['status'][] = ['RECEIVED', 'IN_REVIEW', 'INTERVIEW'];
const RECOMMENDED_SHOWN = 3;

interface UpcomingRow {
  application: Application;
  interview: Interview & { scheduledAt: string };
  title: string | null;
  companyName: string | null;
}

/** EXT-APP-02 : entretiens à venir du candidat, plus proches d'abord, avec l'intitulé de l'offre. */
async function loadUpcoming(applications: Application[]): Promise<UpcomingRow[]> {
  const now = Date.now();
  const upcoming = applications
    // Only confirmed interviews have a date; proposed slots are chosen in « Mes candidatures » (BE-INT-02).
    .filter(
      (a) =>
        a.status === 'INTERVIEW' &&
        interviewState(a.interview) === 'CONFIRMED' &&
        new Date(a.interview!.scheduledAt!).getTime() >= now,
    )
    .sort((a, b) => a.interview!.scheduledAt!.localeCompare(b.interview!.scheduledAt!));
  const jobs = await Promise.all(upcoming.map((a) => jobsApi.get(a.jobId).catch(() => null)));
  return upcoming.map((application, i) => ({
    application,
    interview: application.interview as Interview & { scheduledAt: string },
    title: jobs[i]?.title ?? null,
    companyName: jobs[i]?.companyName ?? null,
  }));
}

function countByStatus(applications: Application[]) {
  return Object.fromEntries(FUNNEL_STATUSES.map((s) => [s, applications.filter((a) => a.status === s).length])) as ApplicationsByStatus;
}

/** FE-DASH-01 : où j'en suis (candidatures actives, dernier score) et ce que je devrais regarder ensuite. */
export function CandidateDashboardPage() {
  useDocumentTitle('Tableau de bord');
  const applications = useAsync(() => applicationsApi.mine(), []);
  const recommendations = useAsync(() => jobsApi.recommendations(RECOMMENDED_SHOWN), []);
  const saved = useAsync(() => jobsApi.saved(), []);
  const upcoming = useAsync(
    () => (applications.data ? loadUpcoming(applications.data) : Promise.resolve([])),
    [applications.data],
  );
  const profile = useAsync(
    () => candidatesApi.getMyProfile().catch((e) => (toUiError(e).status === 404 ? null : Promise.reject(e))),
    [],
  );

  const list = applications.data ?? [];
  const active = list.filter((a) => ACTIVE.includes(a.status)).length;
  // `mine` is newest first, so the first application with a score is the latest one.
  const lastScore = list.find((a) => a.matchScore)?.matchScore?.score;
  const needsCv = !profile.loading && (!profile.data || profile.data.cvAnalysisStatus === 'NONE');

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Tableau de bord</h1>
          <p className="page-head__text">Vos candidatures, votre dernier score et les offres faites pour vous.</p>
        </div>
      </header>

      {needsCv && (
        <div style={{ marginBottom: 'var(--space-5)' }}>
          <Alert
            tone="info"
            title={profile.data ? 'Déposez votre CV' : 'Créez votre profil'}
            action={<ButtonLink to="/candidate/profile">Ouvrir mon profil</ButtonLink>}
          >
            Sans profil complet et sans CV analysé, vous ne pouvez ni voir de score ni postuler.
          </Alert>
        </div>
      )}

      {applications.error ? (
        <ErrorState error={applications.error} onRetry={applications.reload} />
      ) : (
        <div className="tiles">
          <StatTile
            icon="send"
            label="Candidatures actives"
            value={applications.loading ? <Skeleton width={48} height={32} /> : formatInt(active)}
            detail={
              <Link className="text-link" to="/candidate/applications">
                Voir mes candidatures
              </Link>
            }
          />
          <StatTile
            icon="gauge"
            label="Dernier score"
            value={applications.loading ? <Skeleton width={48} height={32} /> : lastScore === undefined ? '—' : formatScore(lastScore)}
            unit={lastScore === undefined ? undefined : '/ 100'}
            detail="Votre candidature la plus récente"
          />
          <StatTile
            icon="star"
            label="Offres recommandées"
            value={recommendations.loading ? <Skeleton width={48} height={32} /> : formatInt(recommendations.data?.length ?? 0)}
            detail={
              <Link className="text-link" to="/candidate/recommendations">
                Voir les recommandations
              </Link>
            }
          />
          <StatTile
            icon="heart"
            label="Offres en favori"
            value={saved.loading ? <Skeleton width={48} height={32} /> : saved.error ? '—' : formatInt(saved.data?.length ?? 0)}
            detail={
              <Link className="text-link" to="/candidate/saved">
                Voir mes favoris
              </Link>
            }
          />
        </div>
      )}

      <div className="dash-charts dash-charts--even">
        {list.some((a) => a.status !== 'WITHDRAWN') && <StatusBreakdown byStatus={countByStatus(list)} />}
        {profile.data && <CompletenessCard profile={profile.data} />}
      </div>

      {upcoming.data && upcoming.data.length > 0 && (
        <section className="stack" aria-labelledby="interviews-title" style={{ marginTop: 'var(--space-7, var(--space-6))' }}>
          <h2 className="section-title" id="interviews-title">
            Entretiens à venir
          </h2>
          <ul className="agenda panel panel--flush">
            {upcoming.data.map(({ application, interview, title, companyName }) => (
              <li key={application.id} className="agenda__item">
                <span className="agenda__when">{formatDateTimeLong(interview.scheduledAt)}</span>
                <span className="agenda__what">
                  <span className="cell-strong">{title ?? 'Offre'}</span>
                  {companyName && <span className="muted"> · {companyName}</span>}
                  <span className="muted">
                    {' '}
                    · {INTERVIEW_MODE_LABEL[interview.mode]}, {formatDuration(interview.durationMinutes)}
                  </span>
                  {canJoinRoom(interview) && (
                    <span className="agenda__where">
                      <Link className="text-link" to={roomPath(application.id)}>
                        Rejoindre l’entretien
                      </Link>
                    </span>
                  )}
                  {interview.location && (
                    <span className="agenda__where">
                      {isLink(interview.location) ? (
                        <a className="text-link" href={interview.location.trim()} target="_blank" rel="noopener noreferrer">
                          Rejoindre la visio
                        </a>
                      ) : (
                        interview.location
                      )}
                    </span>
                  )}
                </span>
                <Link className="text-link" to={`/candidate/applications?id=${application.id}`}>
                  Voir la candidature
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {profile.data && <SalaryEstimateCard profile={profile.data} />}

      <section className="stack" aria-labelledby="reco-title" style={{ marginTop: 'var(--space-7, var(--space-6))' }}>
        <h2 className="section-title" id="reco-title">
          Pour vous
        </h2>
        {recommendations.error ? (
          <ErrorState error={recommendations.error} onRetry={recommendations.reload} />
        ) : recommendations.loading ? (
          <div className="panel">
            <SkeletonRows rows={3} />
          </div>
        ) : recommendations.data?.length ? (
          <ol className="reco">
            {recommendations.data.map((job) => (
              <li key={job.jobId} className="reco__item">
                <Link to={`/candidate/jobs/${job.jobId}`} className="reco__link">
                  <span className="reco__score">
                    <ScoreChip score={job.score} />
                  </span>
                  <span className="reco__title">{job.title}</span>
                  <JobMeta
                    companyName={job.companyName}
                    location={job.location}
                    contractType={job.contractType}
                    experienceLevel={job.experienceLevel}
                  />
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState title="Pas encore de recommandations" action={<ButtonLink to="/candidate/jobs">Parcourir les offres</ButtonLink>}>
            Elles apparaissent dès que votre profil et votre CV sont analysés.
          </EmptyState>
        )}
      </section>
    </div>
  );
}
