import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, resetDb, statusOf } from '../../test/mockDb';
import { mockApplicationsApi } from './applications';
import { mockFirstInterviewsApi as api, noteOf } from './firstInterviews';
import { buildPersonalDataArchive } from './personalData';
import { db } from './store';

beforeEach(resetDb);

const invited = () => db.firstInterviews.find((i) => i.status === 'INVITED')!;
/** An application of the offer that nobody invited yet. */
const waiting = (jobId: string) => db.applications.find((a) => a.jobId === jobId && a.status === 'RECEIVED')!.id;
const completed = () => db.firstInterviews.find((i) => i.status === 'COMPLETED')!;

describe('mock first interview (BE-AIINT)', () => {
  it('follows up on a vague answer, then writes notes at the end', async () => {
    loginAs(EMAIL.candidate);
    const { applicationId } = invited();
    expect((await api.mine()).map((i) => i.applicationId)).toEqual([applicationId]);
    expect(await statusOf(api.answer(applicationId, 0, 'Bonjour', null))).toBe(409);
    let interview = await api.start(applicationId, 'AI', true);
    expect(interview).toMatchObject({ status: 'IN_PROGRESS', voiceConsent: false, current: { step: 0, criterion: 'Motivation' } });
    interview = await api.answer(applicationId, 0, '', null);
    expect(interview.current).toMatchObject({ criterion: 'Expérience', followUp: false });
    interview = await api.answer(applicationId, 1, 'Le projet avançait bien, le résultat était bon.', null);
    expect(interview.current).toMatchObject({ question: 1, followUp: true });
    expect(await statusOf(api.answer(applicationId, 1, 'Encore', null))).toBe(409);
    interview = await api.answer(applicationId, 2, 'J’ai écrit une API pour 40 clients.', null);
    expect(interview.current?.criterion).toBe('Travail en équipe');
    interview = await api.answer(applicationId, 3, '', null);
    expect(interview.status).toBe('COMPLETED');
    expect(interview.notes?.criteria.map((c) => c.level)).toEqual(['NONE', 'SOLID', 'NONE']);
    expect(buildPersonalDataArchive(invitedCandidate(), null)).toMatchObject({ firstInterviews: [{ status: 'COMPLETED' }] });

    const withdrawn = await api.withdrawConsent(applicationId);
    expect(withdrawn).toMatchObject({ status: 'INVITED', withoutAiOnly: true, exchanges: [], notes: null });
    expect(await statusOf(api.start(applicationId, 'AI', false))).toBe(409);
    await api.start(applicationId, 'WITHOUT_AI', false);
    expect(await statusOf(api.submitForm(applicationId, ['', ' ', '']))).toBe(400);
    expect(await api.submitForm(applicationId, ['Le métier', '', ''])).toMatchObject({ status: 'COMPLETED', notes: null });
    expect(await statusOf(api.withdrawConsent(applicationId))).toBe(409);
  });

  const invitedCandidate = () => db.accounts.find((a) => a.email === EMAIL.candidate)!.id;

  it('lets a company read and review, without the answers of others', async () => {
    const { applicationId, jobId } = completed();
    loginAs(EMAIL.recruiter);
    expect((await api.ofJob(jobId))[0]).toMatchObject({ status: 'COMPLETED', reviewed: false });
    const read = await api.ofApplication(applicationId);
    expect(read.exchanges).toHaveLength(4);
    expect((await api.review(applicationId, { Motivation: 3 }, 'À revoir')).review).toMatchObject({ comment: 'À revoir' });
    db.firstInterviews.push({ ...completed(), applicationId: waiting(jobId), status: 'IN_PROGRESS' });
    expect(await statusOf(api.review(waiting(jobId), {}, null))).toBe(409);
    expect(await statusOf(api.recording(applicationId, 0))).toBe(404);
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(api.ofApplication(applicationId))).toBe(403);
    expect(await statusOf(api.setup(jobId))).toBe(403);
    loginAs(EMAIL.candidate);
    expect(await statusOf(api.my(applicationId))).toBe(404);
  });

  it('invites chosen candidates, and gives time again once expired', async () => {
    loginAs(EMAIL.recruiter);
    const { jobId } = completed();
    const applicationId = waiting(jobId);
    expect((await api.invite(jobId, [applicationId])).invited).toHaveLength(1);
    expect((await api.invite(jobId, [applicationId, completed().applicationId, 'unknown'])).failed).toHaveLength(3);
    db.firstInterviews.at(-1)!.expiresAt = '2020-01-01T00:00:00Z';
    expect((await api.invite(jobId, [applicationId])).invited).toHaveLength(1);
    expect(await api.announcement(jobId)).toMatchObject({ enabled: true, questions: 3 });
    const { jobId: _job, saved: _saved, ...setup } = await api.setup(jobId);
    await api.saveSetup(jobId, { ...setup, enabled: false, autoInvite: true });
    expect(await api.announcement(jobId)).toMatchObject({ enabled: false });
    expect(await statusOf(api.invite(jobId, [applicationId]))).toBe(409);
    expect(await api.setup(db.jobs[1].id)).toMatchObject({ saved: false, questions: { length: 4 } });
  });

  it('invites a new application by itself when the offer asks for it', async () => {
    const job = db.jobs.find((j) => j.status === 'PUBLISHED' && !db.applications.some((a) => a.jobId === j.id && a.candidateId === db.accounts[0].id) && !j.screeningQuestions?.length)!;
    db.firstInterviewSetups[job.id] = { ...Object.values(db.firstInterviewSetups)[0], autoInvite: true };
    loginAs(EMAIL.candidate);
    const { id } = await mockApplicationsApi.apply(job.id);
    expect(await api.my(id)).toMatchObject({ status: 'INVITED', open: true });
  });

  it('leaves to a person what the rules cannot read', () => {
    expect(noteOf({ criterion: 'Équipe', text: 'Un désaccord ?' }, ['Il pleut.'])).toMatchObject({ level: 'TO_CHECK', missing: [] });
  });
});
