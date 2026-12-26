import { messagesOf } from './campaigns';
import { callNotesOf } from './callNotes';
import { bookingsOf } from './mentoring';
import { referencesOf } from './references';
import type { CVParsingResult } from '../../types';
import { badgesOf } from './jobExtras';
import { arrivalsOf, toMine } from './offers';
import { toMyInterview } from './firstInterviews';
import { toTracked } from './tracker';
import { clone, db, findProfile, now } from './store';

/**
 * Archive de l'export RGPD (BE-USER-05) construite depuis la base de démonstration, avec la même forme que
 * user-service : seulement ce que le candidat voit déjà (ni notes d'équipe, ni identifiants des recruteurs).
 * La démo n'a pas de notifications : cette section est vide.
 */
export function buildPersonalDataArchive(candidateId: string, extractedData: CVParsingResult | null) {
  const account = db.accounts.find((a) => a.id === candidateId);
  const profile = findProfile(candidateId) ?? null;
  const applications = db.applications
    .filter((a) => a.candidateId === candidateId)
    .sort((a, b) => b.appliedAt.localeCompare(a.appliedAt));

  return {
    exportedAt: now(),
    candidateId,
    account: account
      ? { email: account.email, role: account.role, emailVerified: account.emailVerified ?? true, createdAt: account.createdAt }
      : { unavailable: true },
    profile: profile ? clone(profile) : null,
    cv: {
      uploaded: Boolean(profile?.cvUrl),
      analysisStatus: profile?.cvAnalysisStatus ?? null,
      analysedAt: profile?.cvParsedAt ?? null,
      extractedData,
    },
    practiceReports: (db.practiceReports ?? []).filter((r) => r.candidateId === candidateId).map(({ candidateId: _candidate, ...report }) => clone(report)),
    applications: applications.map((a) => ({
      id: a.id,
      jobId: a.jobId,
      status: a.status,
      appliedAt: a.appliedAt,
      coverLetter: a.coverLetter,
      matchScore: clone(a.matchScore),
      statusHistory: a.statusHistory.map((h) => ({ status: h.status, changedAt: h.changedAt, message: h.message ?? null })),
    })),
    messages: applications.flatMap((a) =>
      a.statusHistory
        .filter((h) => h.message)
        .map((h) => ({ applicationId: a.id, status: h.status, sentAt: h.changedAt, message: h.message })),
    ),
    interviews: applications
      .filter((a) => a.interview)
      .map((a) => {
        const interview: Record<string, unknown> = { ...clone(a.interview!) };
        delete interview.proposedBy;
        return { applicationId: a.id, ...interview };
      }),
    notifications: [],
    savedJobs: db.savedJobs
      .filter((s) => s.candidateId === candidateId)
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
      .map((s) => ({ jobId: s.jobId, title: db.jobs.find((j) => j.id === s.jobId)?.title ?? null, savedAt: s.savedAt })),
    portfolio: clone(db.portfolios[candidateId] ?? null),
    talentPools: db.talentLists.flatMap((list) =>
      list.entries
        .filter((e) => e.candidateId === candidateId)
        .map((e) => ({ company: db.companies.find((c) => c.id === list.companyId)?.name ?? null, addedAt: e.addedAt })),
    ),
    companyMessages: messagesOf(candidateId),
    mentoringSessions: bookingsOf(candidateId),
    references: referencesOf(candidateId),
    interviewNotes: callNotesOf(candidateId),
    jobInvitations: db.jobInvitations.filter((i) => i.candidateId === candidateId).map(({ jobId, invitedAt }) => ({ jobId, invitedAt })),
    jobReports: db.jobReports.filter((r) => r.candidateId === candidateId).map(({ jobId, reason, comment, createdAt }) => ({ jobId, reason, comment, createdAt })),
    supportRequests: clone(db.supportRequests.filter((r) => r.authorId === candidateId)),
    reviews: db.reviews
      .filter((r) => r.candidateId === candidateId)
      .map(({ applicationId, companyId, ratings, comment, status, createdAt }) => ({
        applicationId,
        companyId,
        ratings: clone(ratings),
        comment,
        status,
        createdAt,
      })),
    skillBadges: badgesOf(candidateId),
    alerts: db.alerts.filter((a) => a.candidateId === candidateId).map(({ candidateId: _candidate, ...alert }) => clone(alert)),
    // `startedAt` is not kept by the demo.
    technicalTests: db.testAttempts
      .filter((a) => a.candidateId === candidateId)
      .map(({ jobId, submittedAt, score, code }) => ({ jobId, submittedAt, score, code: (code ?? []).map(({ language, code: text }) => ({ language, code: text })) })),
    events: db.events.flatMap((e) =>
      e.registrations.filter((r) => r.candidateId === candidateId).map((r) => ({ eventId: e.id, registeredAt: r.registeredAt })),
    ),
    humanReviews: db.humanReviews
      .filter((r) => r.candidateId === candidateId)
      .map(({ candidateId: _candidate, answeredBy: _recruiter, ...review }) => clone(review)),
    offerLetters: db.offerLetters.filter((l) => l.candidateId === candidateId && l.sent).map(toMine),
    onboardings: arrivalsOf(candidateId).map(({ applicationId, jobTitle, startDate, items }) => ({ applicationId, jobTitle, startDate, items })),
    firstInterviews: db.firstInterviews.filter((i) => i.candidateId === candidateId).map(toMyInterview),
    trackedApplications: db.tracked.filter((t) => t.candidateId === candidateId).map(toTracked),
    conversations: db.messages
      .filter((m) => applications.some((a) => a.id === m.applicationId))
      .map(({ applicationId, fromCandidate, sentAt, content }) => ({ applicationId, fromCandidate, sentAt, content })),
  };
}
