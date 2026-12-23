import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { mockCandidatesApi as candidates } from './candidates';
import { buildPersonalDataArchive } from './personalData';
import { db } from './store';

beforeEach(resetDb);

async function archiveOf(file: Blob) {
  return JSON.parse(await file.text()) as Record<string, unknown> & {
    account: Record<string, unknown>;
    applications: { id: string; statusHistory: Record<string, unknown>[] }[];
    savedJobs: { title: string | null }[];
    cv: Record<string, unknown>;
  };
}

describe('mock personal data export (FE-USER-04)', () => {
  it('builds the archive from the demo data, without the team notes, and audits the export', async () => {
    const account = loginAs(EMAIL.candidate);
    const { file, filename } = await candidates.exportMyData();

    expect(filename).toMatch(/^smartrecruit-export-\d{4}-\d{2}-\d{2}\.json$/);
    const archive = await archiveOf(file);
    expect(archive.candidateId).toBe(account.id);
    expect(archive.account).toEqual({ email: EMAIL.candidate, role: 'CANDIDATE', emailVerified: true, createdAt: account.createdAt });
    expect(archive.profile).toMatchObject({ id: account.id });
    expect(archive.applications.length).toBe(db.applications.filter((a) => a.candidateId === account.id).length);
    expect(archive.applications.length).toBeGreaterThan(0);
    expect(archive.applications[0].statusHistory[0]).not.toHaveProperty('changedBy');
    expect(archive.savedJobs.length).toBe(2);
    expect(archive.savedJobs.every((s) => s.title)).toBe(true);
    expect(archive).toMatchObject({ notifications: [], skillBadges: [] });
    const text = await file.text();
    for (const note of db.notes) expect(text).not.toContain(note.content);
    expect(db.audit[0]).toMatchObject({ action: 'PERSONAL_DATA_EXPORTED', actorId: account.id, resourceId: account.id });
  });

  it('exports an account without profile and refuses the other roles', async () => {
    loginAsNew('CANDIDATE');
    const archive = await archiveOf((await candidates.exportMyData()).file);
    expect(archive.profile).toBeNull();
    expect(archive.cv).toEqual({ uploaded: false, analysisStatus: null, analysedAt: null, extractedData: null });
    expect(archive.applications).toEqual([]);

    loginAs(EMAIL.recruiter);
    expect(await statusOf(candidates.exportMyData())).toBe(403);
  });
});

describe('mock personal data of the other services', () => {
  it('gathers what the candidate did everywhere, and nothing of the others', async () => {
    const { id } = loginAs(EMAIL.candidate);
    const application = db.applications.find((a) => a.candidateId === id)!;
    const companyId = db.companies[0].id;
    const at = '2026-10-10T10:00:00Z';
    for (const candidateId of [id, 'other']) {
      db.alerts.push({ id: `alert-${candidateId}`, candidateId, name: null, keyword: 'java', location: null, skills: [], contractType: null, experienceLevel: null, createdAt: at });
      db.jobReports.push({ jobId: application.jobId, candidateId, reason: 'SCAM', comment: null, createdAt: at, closed: false });
      db.testAttempts.push({ jobId: application.jobId, candidateId, expiresAt: at, submittedAt: at, score: 80 });
      db.events[0].registrations.push({ candidateId, registeredAt: at });
      db.reviews.push({ id: `review-${candidateId}`, applicationId: application.id, companyId, candidateId, ratings: {}, comment: 'Bien', status: 'PUBLISHED', createdAt: at } as never);
    }
    db.tests[application.jobId] = { durationMinutes: 20, passScore: 50, skill: 'SQL', questions: [] };
    db.messages.push({ id: 'm1', applicationId: application.id, senderId: 'recruiter-id', fromCandidate: false, content: 'Bonjour', sentAt: at });
    application.statusHistory[0].message = 'Merci';

    const { file } = await candidates.exportMyData();
    const archive = await archiveOf(file);
    expect(archive).toMatchObject({
      skillBadges: [{ skill: 'SQL', level: 'ADVANCED' }],
      alerts: [{ id: `alert-${id}`, keyword: 'java' }],
      technicalTests: [{ jobId: application.jobId, submittedAt: at, score: 80 }],
      jobReports: [{ jobId: application.jobId, reason: 'SCAM' }],
      events: [{ eventId: db.events[0].id, registeredAt: at }],
      conversations: [{ applicationId: application.id, fromCandidate: false, content: 'Bonjour' }],
      portfolio: null,
    });
    for (const list of ['skillBadges', 'alerts', 'technicalTests', 'jobReports', 'events', 'conversations']) expect(archive[list], list).toHaveLength(1);
    expect((archive.reviews as { comment: string }[]).filter((r) => r.comment === 'Bien')).toHaveLength(1);
    expect(archive.messages).toContainEqual(expect.objectContaining({ applicationId: application.id, message: 'Merci' }));
    expect(archive.interviews).toHaveLength(1);
    expect(await file.text()).not.toMatch(/recruiter-id|proposedBy/);
  });

  it('marks the account as unavailable when it is held elsewhere', () => {
    expect(buildPersonalDataArchive('elsewhere', null)).toMatchObject({ account: { unavailable: true }, profile: null, savedJobs: [] });
  });

  it('keeps a saved offer that no longer exists, without its title', () => {
    const { id } = loginAs(EMAIL.candidate);
    db.savedJobs = [{ candidateId: id, jobId: 'gone', savedAt: '2026-10-10T10:00:00Z' }];
    expect(buildPersonalDataArchive(id, null).savedJobs).toEqual([{ jobId: 'gone', title: null, savedAt: '2026-10-10T10:00:00Z' }]);
  });
});
