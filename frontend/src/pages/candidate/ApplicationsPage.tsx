import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { applicationsApi } from '../../api/applications';
import { callNotesApi } from '../../api/callNotes';
import { fairnessApi } from '../../api/fairness';
import { firstInterviewsApi } from '../../api/firstInterviews';
import { offersApi } from '../../api/offers';
import { referencesApi } from '../../api/references';
import { reviewsApi } from '../../api/reviews';
import { jobsApi, type JobSummary } from '../../api/jobs';
import { MyFirstInterviewNotice } from '../../components/domain/MyFirstInterviewNotice';
import { MyCallNotes } from '../../components/domain/MyCallNotes';
import { MyReferences } from '../../components/domain/MyReferences';
import { MyOfferNotice } from '../../components/domain/MyOfferNotice';
import { HumanReviewPanel } from '../../components/domain/HumanReviewPanel';
import { InterviewSummary } from '../../components/domain/InterviewSummary';
import { PastInterviews } from '../../components/domain/PastInterviews';
import { PendingApplications } from '../../components/domain/PendingApplications';
import { RecruitmentTimeline } from '../../components/domain/RecruitmentTimeline';
import { RejectionNotice } from '../../components/domain/RejectionNotice';
import { ReviewPanel } from '../../components/domain/ReviewPanel';
import { testsApi } from '../../api/jobExtras';
import { MessageThread } from '../../components/domain/MessageThread';
import { ScreeningAnswers } from '../../components/domain/ScreeningAnswers';
import { StatusTimeline } from '../../components/domain/StatusTimeline';
import { Button, ButtonLink } from '../../components/ui/Button';
import { ScoreBreakdown, ScoreChip } from '../../components/ui/ScoreBreakdown';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { ApplicationStatusTag, InterviewStatusTag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { downloadBlob } from '../../lib/csv';
import { formatDateShort, formatDateTimeLong, formatScore } from '../../lib/format';
import { icsFilename } from '../../lib/ics';
import { canJoinRoom, interviewState, roomPath } from '../../lib/interview';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { APPLICATION_STATUS_TRANSITIONS, type Application, type ApplicationStatus } from '../../types';

interface Row {
  application: Application;
  job: JobSummary | null;
}

/** BE-COMP-06 : un avis se donne une fois la décision prise. */
const FINISHED: ApplicationStatus[] = ['ACCEPTED', 'REJECTED'];

async function loadRows(): Promise<Row[]> {
  const applications = await applicationsApi.mine();
  // Offers are fetched once each; a removed offer still shows the application.
  const ids = [...new Set(applications.map((a) => a.jobId))];
  const jobs = await Promise.all(ids.map((id) => jobsApi.get(id).catch(() => null)));
  const byId = new Map(ids.map((id, i) => [id, jobs[i]]));
  return applications.map((application) => ({ application, job: byId.get(application.jobId) ?? null }));
}

export function ApplicationsPage() {
  useDocumentTitle('Mes candidatures');
  const notify = useToast();
  const [params, setParams] = useSearchParams();
  const rows = useAsync(loadRows, []);
  // The reviews already given are a bonus: null when they cannot be read, and the form is not offered.
  const reviews = useAsync(() => reviewsApi.mine().catch(() => null), []);
  const humanReviews = useAsync(() => fairnessApi.myReviews().catch(() => null), []);
  // Only an accepted candidate can have received one.
  const accepted = (rows.data ?? []).some((r) => r.application.status === 'ACCEPTED');
  const references = useAsync(() => referencesApi.mine(), []);
  const offers = useAsync(async () => (accepted ? offersApi.mine() : []), [accepted]);
  // A bonus as well: the page stays usable without them.
  const firstInterviews = useAsync(() => firstInterviewsApi.mine().catch(() => []), []);
  const callNotes = useAsync(() => callNotesApi.mine().catch(() => []), []);
  const [withdrawing, setWithdrawing] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [chosenSlot, setChosenSlot] = useState<string | null>(null);
  const [interviewBusy, setInterviewBusy] = useState<'confirm' | 'ics' | null>(null);

  const list = rows.data ?? [];

  // A new application is scored in the background: refresh quietly until every score has arrived.
  const awaitingScore = list.some((r) => !r.application.matchScore && r.application.status !== 'WITHDRAWN');
  useEffect(() => {
    if (!awaitingScore) return;
    const timer = setInterval(() => {
      applicationsApi.mine().then(
        (fresh) =>
          rows.setData((prev) =>
            (prev ?? []).map((r) => ({ ...r, application: fresh.find((a) => a.id === r.application.id) ?? r.application })),
          ),
        () => undefined,
      );
    }, 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awaitingScore]);
  const selectedId = params.get('id') ?? list[0]?.application.id;
  const selected = list.find((r) => r.application.id === selectedId);

  function select(id: string) {
    setParams({ id }, { replace: true });
    setConfirmWithdraw(false);
    setActionError(null);
    setChosenSlot(null);
  }

  function replace(updated: Application) {
    rows.setData((prev) => (prev ?? []).map((r) => (r.application.id === updated.id ? { ...r, application: updated } : r)));
  }

  /** BE-INT-02: the candidate picks one of the proposed slots; the recruiters are notified. */
  async function confirmSlot(application: Application, slotId: string) {
    setInterviewBusy('confirm');
    setActionError(null);
    try {
      replace(await applicationsApi.confirmInterview(application.id, slotId));
      setChosenSlot(null);
      notify('Créneau confirmé : le recruteur est prévenu.');
    } catch (err) {
      setActionError(toUiError(err).message);
    } finally {
      setInterviewBusy(null);
    }
  }

  async function downloadCalendar(application: Application) {
    setInterviewBusy('ics');
    setActionError(null);
    try {
      downloadBlob(icsFilename(application.id), await applicationsApi.interviewCalendar(application.id));
    } catch (err) {
      setActionError(toUiError(err).message);
    } finally {
      setInterviewBusy(null);
    }
  }

  async function withdraw(application: Application) {
    setWithdrawing(true);
    setActionError(null);
    try {
      await applicationsApi.withdraw(application.id);
      const entry = { status: 'WITHDRAWN' as const, changedAt: new Date().toISOString(), changedBy: application.candidateId, message: null };
      rows.setData((prev) =>
        (prev ?? []).map((r) =>
          r.application.id === application.id
            ? { ...r, application: { ...application, status: entry.status, statusHistory: [...application.statusHistory, entry] } }
            : r,
        ),
      );
      setConfirmWithdraw(false);
      notify('Candidature retirée.');
    } catch (err) {
      setActionError(toUiError(err).message);
    } finally {
      setWithdrawing(false);
    }
  }

  // The tests are a bonus: the page stays usable if job-service does not answer.
  const jobIds = [...new Set(list.map((r) => r.application.jobId))];
  const tests = useAsync(() => testsApi.mine(jobIds).catch(() => []), [jobIds.join(',')]);
  const selectedTest = tests.data?.find((t) => t.jobId === selected?.application.jobId);
  const selectedReferences = references.data?.find((r) => r.applicationId === selected?.application.id);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Mes candidatures</h1>
          <p className="page-head__text">Où en est chaque candidature, et ce qui a compté dans votre score.</p>
        </div>
        <ButtonLink variant="ghost" to="/candidate/tracker">
          Suivre une offre d’un autre site
        </ButtonLink>
      </header>

      <PendingApplications />

      {rows.error ? (
        <ErrorState error={rows.error} onRetry={rows.reload} />
      ) : rows.loading ? (
        <div className="panel">
          <SkeletonRows rows={4} />
        </div>
      ) : list.length === 0 ? (
        <EmptyState title="Aucune candidature pour l’instant" action={<ButtonLink to="/candidate/jobs">Voir les offres</ButtonLink>}>
          Ouvrez une offre pour voir votre score, puis postulez en un clic : l’explication du score est jointe à votre
          candidature.
        </EmptyState>
      ) : (
        <div className="split">
          <div className="panel panel--flush">
            <div className="table-wrap">
              <table className="table table--interactive">
                <thead>
                  <tr>
                    <th>Offre</th>
                    <th>Score</th>
                    <th>Statut</th>
                    <th>Envoyée le</th>
                    <th>
                      <span className="visually-hidden">Détail</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {list.map(({ application, job }) => (
                    <tr
                      key={application.id}
                      aria-selected={application.id === selectedId}
                      tabIndex={0}
                      onClick={() => select(application.id)}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), select(application.id))}
                    >
                      <td>
                        <div className="cell-strong">{job?.title ?? 'Offre indisponible'}</div>
                        <div className="muted">{job ? `${job.companyName ?? 'Entreprise'} · ${job.location}` : '—'}</div>
                      </td>
                      <td>
                        <ScoreChip score={application.matchScore?.score} />
                      </td>
                      <td>
                        <ApplicationStatusTag status={application.status} />
                        {application.status === 'INTERVIEW' && interviewState(application.interview) && (
                          <div className="muted">
                            <InterviewStatusTag status={interviewState(application.interview)!} />
                            {interviewState(application.interview) === 'CONFIRMED' && application.interview?.scheduledAt
                              ? ` le ${formatDateShort(application.interview.scheduledAt)}`
                              : ''}
                          </div>
                        )}
                      </td>
                      <td className="muted">{formatDateShort(application.appliedAt)}</td>
                      <td>
                        <Link className="text-link" to={`/candidate/applications?id=${application.id}`} replace>
                          Voir le détail
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {selected && (
            <aside className="panel sticky" aria-label="Détail de la candidature">
              <div className="panel__head">
                <div>
                  <h2 className="panel__title">{selected.job?.title ?? 'Offre indisponible'}</h2>
                  <p className="panel__sub">
                    {selected.job?.companyName ?? '—'} · <ApplicationStatusTag status={selected.application.status} />
                  </p>
                </div>
              </div>

              <RejectionNotice application={selected.application} />

              {selected.application.status === 'ACCEPTED' && <MyOfferNotice applicationId={selected.application.id} letters={offers.data ?? []} />}

              {selected.application.status !== 'WITHDRAWN' && (
                <MyFirstInterviewNotice applicationId={selected.application.id} interviews={firstInterviews.data ?? []} />
              )}

              {selected.application.matchScore ? (
                <>
                  <p className="detail-score">
                    <span className="serif">{formatScore(selected.application.matchScore.score)}</span>
                    <span className="muted"> / 100</span>
                  </p>
                  <ScoreBreakdown match={selected.application.matchScore} compact />
                </>
              ) : (
                <Alert tone="info">Le score est en cours de calcul par le service d’analyse.</Alert>
              )}

              {humanReviews.data && (
                <HumanReviewPanel
                  key={`review-${selected.application.id}`}
                  application={selected.application}
                  reviews={humanReviews.data}
                  onAsked={(review) => humanReviews.setData((list) => [review, ...(list ?? [])])}
                />
              )}

              {selected.application.interview && selected.application.status === 'INTERVIEW' && interviewState(selected.application.interview) && (
                <>
                  <h3 className="detail-sub">Votre entretien</h3>
                  <InterviewSummary interview={selected.application.interview} hideSlots />
                  {interviewState(selected.application.interview) === 'PROPOSED' && (
                    <fieldset className="fieldset stack">
                      <legend className="field__label">Choisissez un créneau</legend>
                      <div className="choice-group slot-picker">
                        {(selected.application.interview.slots ?? []).map((slot) => (
                          <label key={slot.id} className="choice">
                            <input
                              type="radio"
                              name="interview-slot"
                              value={slot.id}
                              checked={chosenSlot === slot.id}
                              onChange={() => setChosenSlot(slot.id)}
                            />
                            <span className="choice__title">{formatDateTimeLong(slot.startsAt)}</span>
                          </label>
                        ))}
                      </div>
                      <span>
                        <Button
                          disabled={!chosenSlot}
                          loading={interviewBusy === 'confirm'}
                          onClick={() => chosenSlot && confirmSlot(selected.application, chosenSlot)}
                        >
                          Confirmer ce créneau
                        </Button>
                      </span>
                    </fieldset>
                  )}
                  {interviewState(selected.application.interview) === 'CONFIRMED' && (
                    <span className="detail-actions">
                      {canJoinRoom(selected.application.interview) && (
                        <ButtonLink to={roomPath(selected.application.id)}>Rejoindre l’entretien</ButtonLink>
                      )}
                      <Button
                        variant="ghost"
                        loading={interviewBusy === 'ics'}
                        onClick={() => downloadCalendar(selected.application)}
                      >
                        Ajouter à mon agenda
                      </Button>
                    </span>
                  )}
                  {interviewState(selected.application.interview) === 'CANCELLED' && (
                    <Alert tone="neutral">Le recruteur a annulé cet entretien. Il peut vous proposer de nouveaux créneaux.</Alert>
                  )}
                </>
              )}

              {selectedReferences && (
                <MyReferences
                  key={`references-${selected.application.id}`}
                  request={selectedReferences}
                  open={selected.application.status === 'INTERVIEW' || selected.application.status === 'ACCEPTED'}
                  onChange={(request) => references.setData((all) => (all ?? []).map((r) => (r.applicationId === request.applicationId ? request : r)))}
                />
              )}

              {callNotes.data?.filter((n) => n.applicationId === selected.application.id).map((n) => <MyCallNotes key={`${n.applicationId}-${n.round}`} notes={n} onErased={callNotes.reload} />)}

              <PastInterviews application={selected.application} />

              {selected.job?.recruitmentSteps && selected.job.recruitmentSteps.length > 0 && (
                <>
                  <h3 className="detail-sub">Étapes du recrutement</h3>
                  <RecruitmentTimeline steps={selected.job.recruitmentSteps} status={selected.application.status} vertical />
                </>
              )}

              {selectedTest && selected.application.status !== 'WITHDRAWN' && (
                <>
                  <h3 className="detail-sub">Test technique</h3>
                  {selectedTest.state === 'SUBMITTED' ? (
                    <p>
                      Votre note : <strong>{selectedTest.score} %</strong>
                    </p>
                  ) : selectedTest.state === 'GRADING' ? (
                    <p className="muted">Votre code est en cours de correction.</p>
                  ) : selectedTest.state === 'EXPIRED' ? (
                    <p className="muted">Temps écoulé, sans réponse envoyée.</p>
                  ) : (
                    <ButtonLink to={`/candidate/tests/${selected.application.jobId}`}>
                      {selectedTest.state === 'IN_PROGRESS' ? 'Reprendre le test' : 'Passer le test'}
                    </ButtonLink>
                  )}
                </>
              )}

              <ScreeningAnswers answers={selected.application.screeningAnswers} />

              <h3 className="detail-sub">Historique</h3>
              <StatusTimeline history={selected.application.statusHistory} messageLabel="Message du recruteur" />

              <MessageThread
                key={`messages-${selected.application.id}`}
                applicationId={selected.application.id}
                viewer="candidate"
                other={selected.job?.companyName ?? 'L’entreprise'}
              />

              {FINISHED.includes(selected.application.status) && reviews.data && (
                <ReviewPanel
                  key={selected.application.id}
                  applicationId={selected.application.id}
                  companyName={selected.job?.companyName ?? 'cette entreprise'}
                  review={reviews.data.find((r) => r.applicationId === selected.application.id)}
                  onPosted={(review) => reviews.setData((list) => [review, ...(list ?? [])])}
                />
              )}

              {selected.application.coverLetter && (
                <details className="cover-letter">
                  <summary>Ma lettre de motivation</summary>
                  <p className="cover-letter__text">{selected.application.coverLetter}</p>
                </details>
              )}

              <div className="detail-actions">
                {selected.job && (
                  <Link className="text-link" to={`/candidate/jobs/${selected.application.jobId}`}>
                    Voir l’offre
                  </Link>
                )}
                {APPLICATION_STATUS_TRANSITIONS[selected.application.status].includes('WITHDRAWN') &&
                  (confirmWithdraw ? (
                    <span className="confirm-inline">
                      <span>Retirer cette candidature ?</span>
                      <Button variant="danger" loading={withdrawing} onClick={() => withdraw(selected.application)}>
                        Oui, retirer
                      </Button>
                      <Button variant="ghost" onClick={() => setConfirmWithdraw(false)}>
                        Annuler
                      </Button>
                    </span>
                  ) : (
                    <Button variant="ghost" onClick={() => setConfirmWithdraw(true)}>
                      Retirer ma candidature
                    </Button>
                  ))}
              </div>
              {actionError && <Alert tone="error">{actionError}</Alert>}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
