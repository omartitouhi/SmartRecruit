import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, jobByTitle, loginAs, resetDb, statusOf } from '../../test/mockDb';
import type { Application, ApplicationStatus } from '../../types';
import type { PipelineRequest } from '../pipelines';
import { applyRule, mockApplicationsApi as applications } from './applications';
import { mockPipelinesApi as pipelines } from './pipelines';
import { db, recruiterCompany } from './store';

const stage = (name: string, phase: 'IN_REVIEW' | 'INTERVIEW', extra = {}) => ({ name, phase, criteria: [], interviewers: [], ...extra });
const REQUEST: PipelineRequest = {
  stages: [stage('Tri', 'IN_REVIEW'), stage('Test', 'IN_REVIEW'), stage('Technique', 'INTERVIEW', { criteria: ['Architecture'] }), stage('Direction', 'INTERVIEW')],
  rules: [{ trigger: 'TEST_PASSED', targetStage: 2, message: 'Bravo {prenom}, pour {offre} !' }],
};

let application: Application;
const put = (status: ApplicationStatus, extra: Partial<Application> = {}) =>
  Object.assign(application, { status, stageId: null, interview: null, pastInterviews: [], interviewRound: 1, ...extra });

beforeEach(() => {
  resetDb();
  const { id } = loginAs(EMAIL.recruiter);
  const jobIds = db.jobs.filter((j) => j.companyId === recruiterCompany(id)!.id).map((j) => j.id);
  application = db.applications.find((a) => jobIds.includes(a.jobId) && a.status === 'IN_REVIEW')!;
  // Alone on its offer: the other candidates do not hold any stage.
  db.applications = [application];
});

describe('mock pipelines (BE-PIPE)', () => {
  it('falls back from the offer to the company, then to the two standard stages', async () => {
    const { jobId } = application;
    expect((await pipelines.forJob(jobId)).source).toBe('STANDARD');
    const other = REQUEST.stages.map((s) => ({ ...s, name: `${s.name} commun` }));
    expect(await statusOf(pipelines.saveDefault({ stages: other, rules: [] }))).toBe(409); // a candidate is in review
    put('RECEIVED');
    await pipelines.saveDefault({ stages: other, rules: [] });
    expect(await pipelines.forJob(jobId)).toMatchObject({ source: 'COMPANY', jobId: null });
    await pipelines.saveForJob(jobId, REQUEST);
    expect((await pipelines.forJob(jobId)).stages.map((s) => s.name)).toEqual(['Tri', 'Test', 'Technique', 'Direction']);
    expect((await pipelines.resetJob(jobId)).source).toBe('COMPANY');
  });

  it('refuses an incomplete pipeline, and the pipeline of another company', async () => {
    expect(await statusOf(pipelines.saveForJob(application.jobId, { stages: [stage('Tri', 'IN_REVIEW')], rules: [] }))).toBe(400);
    expect(await statusOf(pipelines.saveForJob(application.jobId, { ...REQUEST, stages: [...REQUEST.stages].reverse() }))).toBe(400);
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(pipelines.saveForJob(application.jobId, REQUEST))).toBe(403);
    expect(jobByTitle('Développeur·se backend')).toBeDefined();
  });

  it('runs several interview rounds, each with its own scorecard', async () => {
    put('RECEIVED');
    const { stages } = await pipelines.saveForJob(application.jobId, REQUEST);
    await applications.updateStatus(application.id, 'INTERVIEW', { stageId: stages[2].id });
    const interview = { scheduledAt: '2099-01-01T09:00:00Z', durationMinutes: 45, mode: 'VIDEO' as const, location: null, status: 'CONFIRMED' as const };
    application.interview = { ...interview };
    expect(await statusOf(applications.updateStatus(application.id, 'INTERVIEW', { stageId: stages[3].id }))).toBe(409);
    application.interview.scheduledAt = '2026-01-01T09:00:00Z';
    await applications.saveEvaluation(application.id, { scores: { Architecture: 4 }, opinion: 'Solide', recommendation: 'FAVORABLE' });
    const moved = await applications.updateStatus(application.id, 'INTERVIEW', { stageId: stages[3].id });
    expect(moved).toMatchObject({ interview: null, interviewRound: 2, pastInterviews: [{ round: 1, stageName: 'Technique' }] });
    expect(await applications.evaluations(application.id)).toMatchObject({ round: 2, count: 0 });
    expect(await applications.evaluations(application.id, 1)).toMatchObject({ count: 1, criteria: [{ label: 'Architecture', average: 4, current: false }] });
  });

  it('moves a candidate forward by rule, never back and never out of a decision', async () => {
    put('RECEIVED');
    const { stages } = await pipelines.saveForJob(application.jobId, REQUEST);
    applyRule(application, 'TEST_PASSED');
    expect(application).toMatchObject({ status: 'INTERVIEW', stageId: stages[2].id });
    const entry = application.statusHistory.at(-1)!;
    expect(entry.changedBy).toBeNull();
    expect(entry.message).not.toMatch(/[{}]/);
    for (const [status, stageId] of [['INTERVIEW', stages[3].id], ['REJECTED', null]] as const) {
      put(status, { stageId });
      applyRule(application, 'TEST_PASSED');
      expect(application.status).toBe(status);
      expect(application.stageId).toBe(stageId);
    }
  });

  it('moves what can be moved in bulk and says why for the rest', async () => {
    put('RECEIVED');
    const accepted = { ...structuredClone(application), id: 'accepted', status: 'ACCEPTED' as const };
    db.applications.push(accepted);
    const result = await applications.bulkMove({ applicationIds: [application.id, 'accepted', 'unknown'], status: 'REJECTED', rejectionReason: 'OTHER' });
    expect(result.updated.map((a) => a.id)).toEqual([application.id]);
    expect(result.failed.map((f) => f.applicationId)).toEqual(['accepted', 'unknown']);
  });

  it('never shows the stages to the candidate', async () => {
    put('RECEIVED');
    const { stages } = await pipelines.saveForJob(application.jobId, REQUEST);
    await applications.updateStatus(application.id, 'IN_REVIEW', { stageId: stages[0].id });
    await applications.updateStatus(application.id, 'IN_REVIEW', { stageId: stages[1].id });
    loginAs(db.accounts.find((a) => a.id === application.candidateId)!.email);
    const [mine] = await applications.mine();
    expect(mine.stageId).toBeNull();
    expect(JSON.stringify(mine)).not.toMatch(/Tri|"Test"/);
    expect(mine.statusHistory).toHaveLength(2);
  });
});
