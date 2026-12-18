import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { mockCandidatesApi as candidates } from './candidates';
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
