import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { applicationsApi, type StatusChangeOptions } from '../../api/applications';
import { candidatesApi } from '../../api/candidates';
import { pipelinesApi } from '../../api/pipelines';
import { firstInterviewsApi } from '../../api/firstInterviews';
import { fairnessApi } from '../../api/fairness';
import { jobsApi } from '../../api/jobs';
import { ApplicationSummaryCard } from '../../components/domain/ApplicationSummaryCard';
import { AvailableTag } from '../../components/domain/AvailableTag';
import { BulkActions } from '../../components/domain/BulkActions';
import { CandidateAvatar } from '../../components/domain/CandidateAvatar';
import { CandidateComparison } from '../../components/domain/CandidateComparison';
import { CandidateCareer, CandidateExtras, CandidateFacts } from '../../components/domain/CandidateSummary';
import { FirstInterviewPanel, type InviteToFirstInterview } from '../../components/domain/FirstInterviewPanel';
import { CallNotesLinks } from '../../components/domain/CallNotesLinks';
import { InterviewEvaluationPanel } from '../../components/domain/InterviewEvaluationPanel';
import { ReferencesPanel } from '../../components/domain/ReferencesPanel';
import { testsApi } from '../../api/jobExtras';
import { recruiterName, recruitersApi } from '../../api/recruiters';
import { MessageThread } from '../../components/domain/MessageThread';
import { TemplatePicker } from '../../components/domain/TemplatePicker';
import { RecommendedCandidates } from '../../components/domain/RecommendedCandidates';
import { ReferralForm } from '../../components/domain/ReferralForm';
import { ScreeningAnswers } from '../../components/domain/ScreeningAnswers';
import { SkillBadges } from '../../components/domain/SkillBadges';
import { SlotSuggestions } from '../../components/domain/SlotSuggestions';
import { InterviewFields } from '../../components/domain/InterviewFields';
import { InterviewPrepPanel } from '../../components/domain/InterviewPrepPanel';
import { InterviewSummary } from '../../components/domain/InterviewSummary';
import { KanbanBoard } from '../../components/domain/KanbanBoard';
import { NotesPanel } from '../../components/domain/NotesPanel';
import { PastInterviews } from '../../components/domain/PastInterviews';
import { Stars } from '../../components/ui/Stars';
import { StatusTimeline } from '../../components/domain/StatusTimeline';
import { Button, ButtonLink } from '../../components/ui/Button';
import { SelectField, TextAreaField } from '../../components/ui/Field';
import { ScoreBreakdown, ScoreChip } from '../../components/ui/ScoreBreakdown';
import { Alert, EmptyState, ErrorState, PageSkeleton, SkeletonRows } from '../../components/ui/States';
import { ApplicationStatusTag, InterviewStatusTag, JobStatusTag, ScoreBandTag, Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { downloadBlob, downloadCsv, openBlob, slugify } from '../../lib/csv';
import { toUiError } from '../../lib/errors';
import { summaryTag } from '../../lib/firstInterview';
import { isEvaluable } from '../../lib/evaluation';
import {
  APPLICATION_STATUS,
  CONTRACT_LABEL,
  formatDateShort,
  formatScore,
  isoDay,
  LEVEL_LABEL,
  pluralize,
} from '../../lib/format';
import { icsFilename } from '../../lib/ics';
import { canJoinRoom, draftErrors, draftToRequest, interviewDraft, interviewState, roomPath, STATUS_MESSAGE_MAX, type InterviewDraft } from '../../lib/interview';
import { destinations, mainMoves, placeOf, placesOf, standardPipeline, type Place } from '../../lib/pipeline';
import { REJECTION_OPTIONS } from '../../lib/rejection';
import { APPLICATIONS_CHANGED_EVENT } from '../../lib/copilot';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { type Application, type ApplicationStatus, type CandidateView, type FirstInterviewSummary, type RejectionReason, type TeamHumanReview, type TestResult } from '../../types';
import { buildRankingCsv, rowName, type RankingRow } from './rankingCsv';

type Row = RankingRow;

async function loadRows(jobId: string): Promise<Row[]> {
  const applications = await applicationsApi.forJob(jobId);
  const candidates = await Promise.all(applications.map((a) => candidatesApi.getCandidate(a.candidateId).catch(() => null)));
  return applications
    .map((application, i) => ({ application, candidate: candidates[i] }))
    .sort((a, b) => (b.application.matchScore?.score ?? -1) - (a.application.matchScore?.score ?? -1))
    .map((row, i) => (row.application.anonymous ? { ...row, alias: `Candidat n°${i + 1}` } : row));
}

/** FE-APP-09 : au-delà, le tableau n'est plus lisible. */
const MAX_COMPARED = 3;

type Filter = 'ALL' | 'TODO' | 'INTERVIEW' | 'DONE';
type View = 'list' | 'board' | 'recommended';

const FILTERS: { id: Filter; label: string; match: (s: ApplicationStatus) => boolean }[] = [
  { id: 'ALL', label: 'Toutes', match: (s) => s !== 'WITHDRAWN' },
  { id: 'TODO', label: 'À examiner', match: (s) => s === 'RECEIVED' || s === 'IN_REVIEW' },
  { id: 'INTERVIEW', label: 'Entretien', match: (s) => s === 'INTERVIEW' },
  { id: 'DONE', label: 'Décidées', match: (s) => s === 'ACCEPTED' || s === 'REJECTED' },
];

/** « Hors critères » (BE-JOB-09), « Cooptée par … » (FE-APP-10) et note du test (FE-JOB-12). */
function ApplicationBadges({ application, test, review, firstInterview }: {
  application: Application;
  test?: TestResult;
  review?: TeamHumanReview;
  firstInterview?: FirstInterviewSummary;
}) {
  const referrer = useAsync(
    () => (application.referredBy ? recruitersApi.get(application.referredBy).then(recruiterName, () => 'un collègue') : Promise.resolve(null)),
    [application.referredBy],
  ).data;
  const setAside = review?.outcome === 'SCORE_SET_ASIDE';
  const waiting = review && !review.answeredAt;
  if (!application.outOfCriteria && !application.referredBy && !test && !setAside && !waiting && !firstInterview) return null;
  return (
    <span className="job-meta__tags">
      {firstInterview && <Tag tone={summaryTag(firstInterview).tone}>{summaryTag(firstInterview).label}</Tag>}
      {waiting && <Tag tone="yellow">Revue humaine demandée</Tag>}
      {setAside && <Tag tone="yellow">Score écarté</Tag>}
      {application.outOfCriteria && <Tag tone="yellow">Hors critères</Tag>}
      {application.referredBy && <Tag tone="blue">Cooptée par {referrer ?? '…'}</Tag>}
      {test && (
        <Tag tone={test.passed ? 'green' : 'grey'}>
          Test : {test.score !== null ? `${test.score} %` : test.state === 'EXPIRED' ? 'non rendu' : test.state === 'GRADING' ? 'en correction' : 'en cours'}
        </Tag>
      )}
      {test?.hasCode && (
        <Link
          className="text-link"
          to={`/recruiter/jobs/${application.jobId}/test/${application.candidateId}`}
          // Inside a clickable row, which would select the candidate instead.
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          Voir le code
        </Link>
      )}
    </span>
  );
}

/** Note moyenne et nombre de notes de l'équipe (EXT-APP-03), vide tant que personne n'a rien écrit. */
function TeamRating({ application }: { application: Application }) {
  if (!application.notesCount) return null;
  return (
    <span className="team-rating">
      {application.averageRating !== null && <Stars value={application.averageRating} />}
      <span className="muted">{pluralize(application.notesCount, 'note')}</span>
    </span>
  );
}

/** Titre professionnel sous le nom (FE-USER-08). */
function Headline({ candidate }: { candidate: CandidateView | null }) {
  if (!candidate || candidate.deleted || !candidate.headline) return null;
  return (
    <span className="candidate-cell__headline muted" title={candidate.headline}>
      {candidate.headline}
    </span>
  );
}

export function CandidateRankingPage() {
  const { jobId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const job = useAsync(() => jobsApi.get(jobId), [jobId]);
  const rows = useAsync(() => loadRows(jobId), [jobId]);
  const reloadRows = rows.reload;
  useEffect(() => {
    window.addEventListener(APPLICATIONS_CHANGED_EVENT, reloadRows);
    return () => window.removeEventListener(APPLICATIONS_CHANGED_EVENT, reloadRows);
  }, [reloadRows]);
  // A move asked from the Kanban board: the detail panel confirms it like any other status change.
  const [requested, setRequested] = useState<{ id: string; place: Place; nonce: number } | null>(null);
  // Without its pipeline the offer still shows its applications, by status.
  const pipeline = useAsync(() => pipelinesApi.forJob(jobId).catch(() => standardPipeline()), [jobId]);
  const places = placesOf(pipeline.data ?? standardPipeline());
  // Scores of the technical test, a bonus next to the matching score (FE-JOB-12).
  const tests = useAsync(() => testsApi.results(jobId).catch(() => []), [jobId]).data ?? [];
  // Human reviews asked by the candidates, a bonus as well (FE-FAIR-03).
  const reviews = useAsync(() => fairnessApi.reviews(jobId).catch(() => []), [jobId]).data ?? [];
  // First interviews led by the AI, a bonus too (FE-AIINT-03).
  const firstInterviews = useAsync(() => firstInterviewsApi.ofJob(jobId).catch(() => []), [jobId]);
  const canInvite = useAsync(() => firstInterviewsApi.announcement(jobId).then((a) => a.enabled, () => false), [jobId]).data ?? false;
  const firstInterviewOf = (applicationId: string) => firstInterviews.data?.find((i) => i.applicationId === applicationId);
  const [checked, setChecked] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  const [compareIssue, setCompareIssue] = useState<string | null>(null);
  useDocumentTitle(job.data ? `Candidatures · ${job.data.title}` : 'Candidatures');

  const filter = FILTERS.find((f) => f.id === params.get('filter')) ?? FILTERS[0]; // the URL may carry anything
  const asked = params.get('view');
  const view: View = asked === 'board' || asked === 'recommended' ? asked : 'list';
  const all = rows.data ?? [];
  const active = all.filter((r) => r.application.status !== 'WITHDRAWN');
  const visible = view === 'board' ? active : all.filter((r) => filter.match(r.application.status));
  const selectedId = params.get('id') ?? visible[0]?.application.id;
  const selected = all.find((r) => r.application.id === selectedId);
  // What a filter hides is out of the selection: no action may reach a candidate who is not on screen.
  const selection = visible.filter((r) => checked.includes(r.application.id));
  const rank = new Map(all.map((r, i) => [r.application.id, i + 1]));

  function update(next: Record<string, string>) {
    const p = new URLSearchParams(params);
    Object.entries(next).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k)));
    setParams(p, { replace: true });
  }

  function replaceApplications(updated: Application[]) {
    const byId = new Map(updated.map((a) => [a.id, a]));
    const revealed = all.some((r) => r.application.anonymous && byId.has(r.application.id) && !byId.get(r.application.id)!.anonymous);
    rows.setData((list) =>
      (list ?? []).map((r) => {
        const application = byId.get(r.application.id);
        return application ? { ...r, application, alias: application.anonymous ? r.alias : undefined } : r;
      }),
    );
    // BE-APP-09: the profile was read without identity, it can now be read in full.
    if (revealed) rows.reload();
  }

  async function inviteToFirstInterview(applicationIds: string[]) {
    const { invited, failed } = await firstInterviewsApi.invite(jobId, applicationIds);
    const ids = invited.map((i) => i.applicationId);
    firstInterviews.setData((list) => [...(list ?? []).filter((i) => !ids.includes(i.applicationId)), ...invited]);
    return { done: ids, failed: failed.map((f) => ({ id: f.applicationId, error: f.error })) };
  }

  function toggleChecked(id: string) {
    setCompareIssue(null);
    setChecked((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]));
  }

  function compare() {
    if (selection.length > MAX_COMPARED) {
      setCompareIssue(`Réduisez votre sélection : ${MAX_COMPARED} candidats au plus peuvent être comparés.`);
      return;
    }
    setComparing(true);
  }

  function exportCsv() {
    if (!job.data) return;
    downloadCsv(`candidatures-${slugify(job.data.title)}-${isoDay()}.csv`, buildRankingCsv(all));
  }

  if (job.error) {
    return (
      <div className="page">
        {job.error.status === 404 || job.error.status === 403 ? (
          <EmptyState title="Offre introuvable" action={<ButtonLink to="/recruiter/jobs">Retour à mes offres</ButtonLink>}>
            Cette offre n’existe pas ou n’appartient pas à votre entreprise.
          </EmptyState>
        ) : (
          <ErrorState error={job.error} onRetry={job.reload} />
        )}
      </div>
    );
  }
  if (job.loading || !job.data) return <PageSkeleton />;

  const detail = selected && (
    <CandidateDetail
      key={`${selected.application.id}:${requested?.id === selected.application.id ? requested.nonce : 0}`}
      row={selected}
      jobTitle={job.data.title}
      places={places}
      requested={requested?.id === selected.application.id ? requested.place : null}
      firstInterview={firstInterviewOf(selected.application.id)}
      onInvite={canInvite ? inviteToFirstInterview : undefined}
      onUpdated={(updated) => replaceApplications([updated])}
    />
  );

  return (
    <div className="page">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/recruiter/jobs">Mes offres</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{job.data.title}</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">{job.data.title}</h1>
          <p className="page-head__text">
            {job.data.location} · {CONTRACT_LABEL[job.data.contractType]} · {LEVEL_LABEL[job.data.experienceLevel]} ·{' '}
            <JobStatusTag status={job.data.status} />
          </p>
        </div>
        <div className="detail-actions">
          {rows.data && <p className="muted">{pluralize(active.length, 'candidature')}, triées par score</p>}
          {view === 'list' && (
            <Button variant="ghost" disabled={selection.length < 2} onClick={compare}>
              Comparer{selection.length ? ` (${selection.length})` : ''}
            </Button>
          )}
          {job.data.status === 'PUBLISHED' && <ReferralForm jobId={jobId} />}
          <ButtonLink variant="ghost" to={`/recruiter/jobs/${jobId}/pipeline`}>
            Modifier les étapes
          </ButtonLink>
          <ButtonLink variant="ghost" to={`/recruiter/jobs/${jobId}/first-interview`}>
            Régler le premier entretien
          </ButtonLink>
          <Button variant="ghost" disabled={!active.length} onClick={exportCsv}>
            Exporter en CSV
          </Button>
        </div>
      </header>

      <div className="ranking-bar">
        {view === 'list' ? (
          <div className="segmented" role="tablist" aria-label="Filtrer les candidatures">
            {FILTERS.map((f) => {
              const count = all.filter((r) => f.match(r.application.status)).length;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={filter.id === f.id}
                  className="segmented__item"
                  onClick={() => update({ filter: f.id === 'ALL' ? '' : f.id, id: '' })}
                >
                  {f.label}
                  <span className="segmented__count">{count}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="muted ranking-bar__hint">
            {view === 'board'
              ? 'Glissez une carte vers une autre colonne, ou utilisez ses boutons. Seules les étapes autorisées sont possibles.'
              : 'Candidats de la CVthèque les plus compatibles avec l’offre. Le score aide à trier, il ne décide pas.'}
          </p>
        )}
        <div className="segmented" role="group" aria-label="Affichage">
          <button type="button" className="segmented__item" aria-pressed={view === 'list'} onClick={() => update({ view: '' })}>
            Liste
          </button>
          <button
            type="button"
            className="segmented__item"
            aria-pressed={view === 'board'}
            onClick={() => update({ view: 'board', filter: '' })}
          >
            Pipeline
          </button>
          <button
            type="button"
            className="segmented__item"
            aria-pressed={view === 'recommended'}
            onClick={() => update({ view: 'recommended', filter: '', id: '' })}
          >
            Candidats recommandés
          </button>
        </div>
      </div>

      {compareIssue && <Alert tone="error">{compareIssue}</Alert>}
      {comparing && view === 'list' && selection.length >= 2 && selection.length <= MAX_COMPARED && (
        <CandidateComparison rows={selection} onClose={() => setComparing(false)} />
      )}

      {view === 'list' && (
        <BulkActions
          rows={selection.map((r) => ({
            application: r.application,
            name: rowName(r),
            firstName: r.candidate && !r.candidate.deleted && !r.candidate.anonymous ? r.candidate.firstName : null,
          }))}
          places={places}
          jobTitle={job.data.title}
          onMoved={replaceApplications}
          onInvite={canInvite ? inviteToFirstInterview : undefined}
          onClear={(ids) => setChecked((current) => current.filter((id) => !ids.includes(id)))}
        />
      )}

      {view === 'recommended' ? (
        <RecommendedCandidates job={job.data} />
      ) : rows.error ? (
        <ErrorState error={rows.error} onRetry={rows.reload} />
      ) : rows.loading || pipeline.loading ? (
        <div className="panel">
          <SkeletonRows rows={5} />
        </div>
      ) : visible.length === 0 ? (
        <EmptyState title={all.length ? 'Rien dans cette catégorie' : 'Aucune candidature pour l’instant'}>
          {all.length
            ? 'Choisissez un autre filtre pour voir les autres candidatures.'
            : 'Les candidatures apparaîtront ici dès leur envoi, déjà classées par score.'}
        </EmptyState>
      ) : view === 'board' ? (
        <div className="split split--board">
          <KanbanBoard
            items={visible}
            places={places}
            selectedId={selectedId}
            onSelect={(id) => update({ id })}
            onMove={(id, place) => {
              setRequested({ id, place, nonce: Date.now() });
              update({ id });
            }}
            renderCard={({ application, candidate, alias }) => (
              <>
                <span className="board__name candidate-cell">
                  <CandidateAvatar candidate={candidate} />
                  <span>
                    <span className="muted num">#{rank.get(application.id)}</span>{' '}
                    <span className={candidate?.deleted ? 'muted' : 'cell-strong'}>{rowName({ application, candidate, alias })}</span>{' '}
                    <AvailableTag candidate={candidate} />
                    <Headline candidate={candidate} />
                  </span>
                </span>
                <span className="board__meta">
                  <ScoreChip score={application.matchScore?.score} />
                  <TeamRating application={application} />
                </span>
                <ApplicationBadges
                  application={application}
                  test={tests.find((t) => t.candidateId === application.candidateId)}
                  review={reviews.find((r) => r.applicationId === application.id)}
                  firstInterview={firstInterviewOf(application.id)}
                />
              </>
            )}
          />
          {detail}
        </div>
      ) : (
        <div className="split">
          <div className="panel panel--flush">
            <div className="table-wrap">
              <table className="table table--interactive">
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Tout sélectionner"
                        checked={selection.length === visible.length}
                        ref={(box) => {
                          if (box) box.indeterminate = selection.length > 0 && selection.length < visible.length;
                        }}
                        onChange={() => setChecked(selection.length === visible.length ? [] : visible.map((r) => r.application.id))}
                      />
                    </th>
                    <th>#</th>
                    <th>Candidat·e</th>
                    <th>Score</th>
                    <th>Statut</th>
                    <th>Équipe</th>
                    <th>Reçue le</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map(({ application, candidate, alias }) => (
                    <tr
                      key={application.id}
                      aria-selected={application.id === selectedId}
                      tabIndex={0}
                      onClick={() => update({ id: application.id })}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), update({ id: application.id }))}
                    >
                      <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Sélectionner ${rowName({ application, candidate, alias })}`}
                          checked={checked.includes(application.id)}
                          onChange={() => toggleChecked(application.id)}
                        />
                      </td>
                      <td className="muted num">{rank.get(application.id)}</td>
                      <td>
                        <span className="candidate-cell">
                          <CandidateAvatar candidate={candidate} />
                          <span>
                            <span className={candidate?.deleted ? 'muted' : 'cell-strong'}>{rowName({ application, candidate, alias })}</span>{' '}
                            <AvailableTag candidate={candidate} />
                            <Headline candidate={candidate} />
                          </span>
                        </span>
                        <ApplicationBadges
                          application={application}
                          test={tests.find((t) => t.candidateId === application.candidateId)}
                          review={reviews.find((r) => r.applicationId === application.id)}
                          firstInterview={firstInterviewOf(application.id)}
                        />
                        <ApplicationSummaryCard candidateId={application.candidateId} jobId={application.jobId} />
                      </td>
                      <td>
                        <ScoreChip score={application.matchScore?.score} /> <ScoreBandTag score={application.matchScore?.score} />
                      </td>
                      <td>
                        <ApplicationStatusTag status={application.status} />
                        <StageName application={application} places={places} />
                        {application.status === 'INTERVIEW' && interviewState(application.interview) && (
                          <> <InterviewStatusTag status={interviewState(application.interview)!} /></>
                        )}
                      </td>
                      <td>
                        <TeamRating application={application} />
                      </td>
                      <td className="muted">{formatDateShort(application.appliedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {detail}
        </div>
      )}
    </div>
  );
}

/** Étape de l'offre sous le statut, quand l'offre en a plus que les deux étapes standard (BE-PIPE-01). */
function StageName({ application, places }: { application: Application; places: Place[] }) {
  const place = placeOf(places, application);
  if (!place?.stageId || place.label === APPLICATION_STATUS[place.status].label) return null;
  return <span className="stage-name muted">{place.label}</span>;
}

function CandidateDetail({ row, jobTitle, places, requested, firstInterview, onInvite, onUpdated }: {
  row: Row;
  jobTitle: string;
  places: Place[];
  requested: Place | null;
  firstInterview?: FirstInterviewSummary;
  /** Absent si l'offre n'a pas de premier entretien. */
  onInvite?: InviteToFirstInterview;
  onUpdated: (a: Application) => void;
}) {
  const notify = useToast();
  const { application, candidate } = row;
  const name = rowName(row);
  const [busy, setBusy] = useState<'move' | 'cv' | 'interview' | 'ics' | 'cancel' | null>(null);
  // A status change is confirmed before it is sent: decisions cannot be undone.
  const [pending, setPending] = useState<Place | null>(requested);
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState<RejectionReason | ''>('');
  const [reasonError, setReasonError] = useState<string>();
  const [planNow, setPlanNow] = useState(true);
  const [draft, setDraft] = useState<InterviewDraft>(() => interviewDraft(null));
  const [draftIssues, setDraftIssues] = useState<Record<string, string>>({});
  const [rescheduling, setRescheduling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const interview = interviewState(application.interview);
  const activeInterview = interview === 'PROPOSED' || interview === 'CONFIRMED';
  const [error, setError] = useState<string | null>(null);
  const moves = mainMoves(places, application);
  // Any other stage: a step skipped, or a step back.
  const others = destinations(places, application).filter((p) => !moves.includes(p));

  function choose(place: Place | null) {
    setPending(place);
    // Another interview stage starts from new slots, not from those of the last interview.
    if (place?.status === 'INTERVIEW') setDraft(interviewDraft(null));
    setMessage('');
    setReason('');
    setReasonError(undefined);
    setDraftIssues({});
    setError(null);
  }

  async function move({ status, stageId, label }: Place) {
    const options: StatusChangeOptions = stageId ? { stageId } : {};
    if (message.trim()) options.message = message.trim();
    if (status === 'REJECTED') {
      if (!reason) {
        setReasonError('Choisissez un motif : le candidat saura quoi améliorer.');
        return;
      }
      options.rejectionReason = reason;
    }
    // BE-INT-01: moving to INTERVIEW can propose slots right away (status first, then the proposal).
    const proposeNow = status === 'INTERVIEW' && planNow;
    if (proposeNow) {
      const issues = draftErrors(draft);
      setDraftIssues(issues);
      if (Object.keys(issues).length) return;
    }
    setBusy('move');
    setError(null);
    let moved: Application | null = null;
    try {
      moved = Object.keys(options).length
        ? await applicationsApi.updateStatus(application.id, status, options)
        : await applicationsApi.updateStatus(application.id, status);
      const updated = proposeNow ? await applicationsApi.proposeInterview(application.id, draftToRequest(draft)) : moved;
      applyUpdate(updated);
      setPending(null);
      setMessage('');
      notify(
        proposeNow
          ? `Candidature passée à « ${label} » : les créneaux sont envoyés au candidat.`
          : `Candidature passée à « ${label} ».`,
      );
    } catch (err) {
      // The status may have changed even if the proposal failed: show it, the slots can be proposed again.
      if (moved) {
        applyUpdate(moved);
        setPending(null);
      }
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  function applyUpdate(updated: Application) {
    onUpdated({
      ...application,
      ...updated,
      notesCount: updated.notesCount ?? application.notesCount,
      averageRating: updated.averageRating ?? application.averageRating,
    });
  }

  async function propose() {
    const issues = draftErrors(draft);
    setDraftIssues(issues);
    if (Object.keys(issues).length) return;
    setBusy('interview');
    setError(null);
    try {
      applyUpdate(await applicationsApi.proposeInterview(application.id, draftToRequest(draft)));
      setRescheduling(false);
      notify('Créneaux envoyés : le candidat choisit le sien dans son espace.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  async function cancelInterview() {
    setBusy('cancel');
    setError(null);
    try {
      applyUpdate(await applicationsApi.cancelInterview(application.id));
      setConfirmCancel(false);
      notify('Entretien annulé : le candidat est prévenu.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  async function downloadCalendar() {
    setBusy('ics');
    setError(null);
    try {
      downloadBlob(icsFilename(application.id), await applicationsApi.interviewCalendar(application.id));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  async function openCv() {
    setBusy('cv');
    setError(null);
    try {
      openBlob(await candidatesApi.downloadCv(application.candidateId));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  const live = candidate && !candidate.deleted ? candidate : null;
  const templateValues = { prenom: live && !live.anonymous ? live.firstName : null, offre: jobTitle };
  const decision = pending?.status === 'ACCEPTED' || pending?.status === 'REJECTED';

  return (
    <aside className="panel sticky detail" aria-label="Détail du candidat">
      <div className="panel__head">
        <div className="candidate-cell">
          <CandidateAvatar candidate={candidate} size="lg" />
          <div>
            <h2 className="panel__title">{name}</h2>
            {live?.headline && <p className="panel__sub">{live.headline}</p>}
            <p className="panel__sub">
              {application.matchScore ? `Score ${formatScore(application.matchScore.score)} / 100 · ` : ''}
              <ApplicationStatusTag status={application.status} /> <StageName application={application} places={places} />{' '}
              <AvailableTag candidate={candidate} />
            </p>
          </div>
        </div>
      </div>

      {application.status === 'ACCEPTED' && !candidate?.deleted && (
        <p className="detail-actions">
          <ButtonLink variant="ghost" to={`/recruiter/offers/${application.id}?job=${application.jobId}`}>
            Ouvrir la proposition d’embauche
          </ButtonLink>
        </p>
      )}

      {candidate?.deleted && (
        <Alert tone="neutral" title="Compte supprimé">
          Ce candidat a exercé son droit à l’oubli. Ses données personnelles ne sont plus disponibles.
        </Alert>
      )}

      {application.anonymous && (
        <Alert tone="info" title="Recrutement anonyme">
          L’identité, la formation, la lettre et le CV seront visibles dès le passage en entretien.
        </Alert>
      )}

      {live && (
        <>
          {live.about && <p className="detail__about">{live.about}</p>}
          {!live.anonymous && <CandidateFacts candidate={live} />}
        </>
      )}

      {application.matchScore && <ScoreBreakdown match={application.matchScore} compact />}

      <ScreeningAnswers answers={application.screeningAnswers} />

      {application.coverLetter && (
        <details className="cover-letter">
          <summary>Lettre de motivation</summary>
          <p className="cover-letter__text">{application.coverLetter}</p>
        </details>
      )}

      <FirstInterviewPanel application={application} interview={firstInterview} onInvite={onInvite} />

      {application.status === 'INTERVIEW' && (
        <>
          <h3 className="detail-sub">Entretien</h3>
          {rescheduling ? (
            <div className="stack">
              <SlotSuggestions applicationId={application.id} draft={draft} onChange={setDraft} />
              <InterviewFields value={draft} onChange={setDraft} errors={draftIssues} />
              {activeInterview && (
                <p className="field__hint">Les nouveaux créneaux remplacent l’entretien actuel ; le candidat choisit à nouveau.</p>
              )}
              <span className="detail-actions">
                <Button loading={busy === 'interview'} onClick={propose}>
                  Envoyer les créneaux
                </Button>
                <Button variant="ghost" disabled={busy !== null} onClick={() => setRescheduling(false)}>
                  Annuler
                </Button>
              </span>
            </div>
          ) : (
            <>
              {application.interview && interview ? (
                <InterviewSummary interview={application.interview} />
              ) : (
                <p className="muted">Aucun créneau proposé pour l’instant.</p>
              )}
              {interview === 'PROPOSED' && <p className="field__hint">En attente du choix du candidat.</p>}
              <span className="detail-actions">
                {canJoinRoom(application.interview) && <ButtonLink to={roomPath(application.id)}>Rejoindre l’entretien</ButtonLink>}
                <Button
                  variant="ghost"
                  disabled={busy !== null || pending !== null}
                  onClick={() => {
                    setDraft(interviewDraft(interview === 'CANCELLED' ? null : application.interview));
                    setDraftIssues({});
                    setConfirmCancel(false);
                    setRescheduling(true);
                  }}
                >
                  {activeInterview ? 'Re-proposer des créneaux' : 'Proposer des créneaux'}
                </Button>
                {interview === 'CONFIRMED' && (
                  <Button variant="ghost" loading={busy === 'ics'} disabled={busy !== null} onClick={downloadCalendar}>
                    Ajouter à mon agenda
                  </Button>
                )}
                {activeInterview &&
                  (confirmCancel ? (
                    <span className="confirm-inline">
                      <span>Annuler l’entretien ?</span>
                      <Button variant="danger" loading={busy === 'cancel'} onClick={cancelInterview}>
                        Oui, annuler l’entretien
                      </Button>
                      <Button variant="ghost" disabled={busy !== null} onClick={() => setConfirmCancel(false)}>
                        Garder
                      </Button>
                    </span>
                  ) : (
                    <Button variant="quiet" disabled={busy !== null || pending !== null} onClick={() => setConfirmCancel(true)}>
                      Annuler l’entretien
                    </Button>
                  ))}
              </span>
              {/* FE-INT-02 — questions personnalisées (AI-INT-01). */}
              <InterviewPrepPanel
                candidateId={application.candidateId}
                jobId={application.jobId}
                candidateName={candidate ? name : undefined}
              />
            </>
          )}
        </>
      )}

      <PastInterviews application={application} team />

      {live && <CandidateCareer candidate={live} />}

      {live && <SkillBadges candidateId={application.candidateId} />}
      {live && <CandidateExtras candidate={live} />}

      <h3 className="detail-sub">Historique</h3>
      <StatusTimeline history={application.statusHistory} team />

      <div className="detail-actions">
        {pending ? (
          <div className="status-change">
            <p className="cell-strong">Passer la candidature à « {pending.label} » ?</p>
            {pending.status === 'INTERVIEW' && (
              <>
                <label className="check">
                  <input type="checkbox" checked={planNow} onChange={(e) => setPlanNow(e.target.checked)} />
                  Proposer des créneaux maintenant
                </label>
                {planNow && <InterviewFields value={draft} onChange={setDraft} errors={draftIssues} />}
              </>
            )}
            {pending.status === 'REJECTED' && (
              <SelectField
                label="Motif du refus"
                placeholder="Choisir un motif"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value as RejectionReason | '');
                  setReasonError(undefined);
                }}
                options={REJECTION_OPTIONS}
                error={reasonError}
              />
            )}
            <TemplatePicker values={templateValues} onPick={setMessage} />
            <TextAreaField
              label="Message au candidat (facultatif)"
              rows={3}
              maxLength={STATUS_MESSAGE_MAX}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              hint={
                decision
                  ? 'Une décision expliquée est mieux reçue : le candidat lit ce message dans son espace.'
                  : 'Le candidat le lit dans l’historique de sa candidature.'
              }
            />
            <span className="confirm-inline">
              <Button loading={busy === 'move'} onClick={() => move(pending)}>
                Confirmer
              </Button>
              <Button variant="ghost" disabled={busy !== null} onClick={() => choose(null)}>
                Annuler
              </Button>
            </span>
          </div>
        ) : (
          moves.map((place, i) => (
            <Button
              key={place.id}
              variant={i === 0 && place.status !== 'REJECTED' ? 'primary' : 'ghost'}
              disabled={busy !== null || rescheduling}
              onClick={() => choose(place)}
            >
              {place.action}
            </Button>
          ))
        )}
        {live?.cvUrl && !pending && (
          <Button variant="ghost" loading={busy === 'cv'} onClick={openCv}>
            Voir le CV
          </Button>
        )}
      </div>
      {others.length > 0 && !pending && (
        <SelectField
          label="Passer à une autre étape"
          placeholder="Choisir une étape"
          value=""
          disabled={busy !== null || rescheduling}
          onChange={(e) => choose(others.find((p) => p.id === e.target.value) ?? null)}
          options={others.map((p) => ({ value: p.id, label: p.label }))}
        />
      )}
      {moves.length === 0 && (
        <p className="field__hint">Décision prise : cette candidature ne peut plus changer de statut.</p>
      )}
      {error && <Alert tone="error">{error}</Alert>}

      {/* FE-INT-03 — grille d'évaluation et synthèse de l'équipe (BE-INT-03). */}
      {interview && <InterviewEvaluationPanel key={`${application.interviewRound ?? 1}:${application.stageId ?? ''}`} applicationId={application.id} evaluable={isEvaluable(application.interview)} />}
      {(interview || (application.pastInterviews?.length ?? 0) > 0) && <CallNotesLinks applicationId={application.id} />}

      {(application.status === 'INTERVIEW' || application.status === 'ACCEPTED') && !candidate?.deleted && <ReferencesPanel applicationId={application.id} />}

      <MessageThread applicationId={application.id} viewer="recruiter" other={name} templateValues={templateValues} />

      <NotesPanel
        applicationId={application.id}
        onStatsChange={(stats) => onUpdated({ ...application, ...stats })}
      />
    </aside>
  );
}
