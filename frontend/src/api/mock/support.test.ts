import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, jobByTitle, loginAs, resetDb, statusOf } from '../../test/mockDb';
import { mockSupportApi as support } from './support';
import { db } from './store';

beforeEach(resetDb);

describe('mock FAQ (BE-SUP-01)', () => {
  it('finds the articles holding every word, without accents or case', async () => {
    loginAs(EMAIL.candidate);
    expect(await support.faq()).toHaveLength(3);
    expect((await support.faq('COMPATIBILITE score')).map((a) => a.question)).toEqual(['Comment mon score de compatibilité est-il calculé ?']);
    expect(await support.faq('score introuvable')).toEqual([]);
  });

  it('is written by admins only', async () => {
    loginAs(EMAIL.admin);
    const created = await support.saveArticle({ question: ' Q ', answer: ' A ' });
    expect(created).toMatchObject({ question: 'Q', answer: 'A' });
    expect(await support.saveArticle({ id: created.id, question: 'Q2', answer: 'A' })).toMatchObject({ id: created.id, question: 'Q2' });
    expect(await statusOf(support.saveArticle({ id: 'nope', question: 'Q', answer: 'A' }))).toBe(404);
    expect(await statusOf(support.saveArticle({ question: ' ', answer: 'A' }))).toBe(400);
    expect(await statusOf(support.saveArticle({ question: 'x'.repeat(201), answer: 'A' }))).toBe(400);
    await support.removeArticle(created.id);
    expect(await support.faq()).toHaveLength(3);
    loginAs(EMAIL.recruiter);
    expect(await statusOf(support.saveArticle({ question: 'Q', answer: 'A' }))).toBe(403);
    expect(await statusOf(support.removeArticle(db.faq[0].id))).toBe(403);
  });
});

describe('mock support requests (BE-SUP-01)', () => {
  it('goes from the author to an admin and back, with an audit event', async () => {
    const author = loginAs(EMAIL.candidate);
    const { id } = await support.send(' Compte ', ' Aide ');
    loginAs(EMAIL.recruiter);
    await support.send('Offre', 'Aide');
    expect(await support.mine()).toHaveLength(1);

    const admin = loginAs(EMAIL.admin);
    expect(await support.requests()).toMatchObject({ totalElements: 2, totalPages: 1, page: 0 });
    // Without an answer only the step changes.
    expect(await support.handle(id, 'IN_PROGRESS', ' ')).toMatchObject({ status: 'IN_PROGRESS', reply: null, repliedAt: null });
    await support.handle(id, 'RESOLVED', ' Fait ');
    expect((await support.requests('RESOLVED')).content.map((r) => r.id)).toEqual([id]);
    expect(db.audit[0]).toMatchObject({ action: 'SUPPORT_REQUEST_HANDLED', resourceId: id, actorId: admin.id });
    expect(await statusOf(support.handle('nope', 'RESOLVED', ''))).toBe(404);

    loginAs(EMAIL.candidate);
    expect(await support.mine()).toEqual([
      expect.objectContaining({ subject: 'Compte', authorId: author.id, authorRole: 'CANDIDATE', reply: 'Fait', repliedAt: expect.any(String) }),
    ]);
    expect(await statusOf(support.requests())).toBe(403);
  });

  it('refuses blank or long texts (400) and an 11th open request (409)', async () => {
    loginAs(EMAIL.candidate);
    expect(await statusOf(support.send('S', ' '))).toBe(400);
    expect(await statusOf(support.send('x'.repeat(151), 'M'))).toBe(400);
    expect(await statusOf(support.send('S', 'x'.repeat(3001)))).toBe(400);
    for (let i = 0; i < 10; i++) await support.send(`S${i}`, 'M');
    expect(await statusOf(support.send('S', 'M'))).toBe(409);
    db.supportRequests[0].status = 'RESOLVED';
    expect(await statusOf(support.send('S', 'M'))).toBeNull();
  });
});

describe('mock job reports (BE-ADMIN-04)', () => {
  const backend = () => jobByTitle('Développeur·se backend').id;
  const frontend = () => jobByTitle('Développeur·se front-end').id;

  it('ranks the most reported offers first, without naming the authors', async () => {
    loginAs(EMAIL.candidate);
    await support.reportJob(frontend(), 'OTHER', ' ');
    await support.reportJob(backend(), 'SCAM', ' Faux ');
    loginAs(EMAIL.skander);
    await support.reportJob(backend(), 'MISLEADING', '');
    loginAs(EMAIL.admin);
    const reported = await support.reportedJobs();
    expect(reported.map((j) => [j.jobId, j.count])).toEqual([[backend(), 2], [frontend(), 1]]);
    expect(reported[0].reports[1]).toEqual({ reason: 'SCAM', comment: 'Faux', createdAt: expect.any(String) });
    expect(reported[1].reports[0].comment).toBeNull();
  });

  it('takes one report per candidate (409), on a published offer (404), and at most 1000 characters (400)', async () => {
    loginAs(EMAIL.candidate);
    await support.reportJob(backend(), 'SCAM', '');
    expect(await statusOf(support.reportJob(backend(), 'SCAM', ''))).toBe(409);
    expect(await statusOf(support.reportJob(jobByTitle('Stage data analyst').id, 'SCAM', ''))).toBe(404);
    expect(await statusOf(support.reportJob(frontend(), 'SCAM', 'x'.repeat(1001)))).toBe(400);
    loginAs(EMAIL.recruiter);
    expect(await statusOf(support.reportJob(frontend(), 'SCAM', ''))).toBe(403);
  });

  it('lets an admin close the reports without withdrawing the offer', async () => {
    loginAs(EMAIL.candidate);
    await support.reportJob(backend(), 'SCAM', '');
    expect(await statusOf(support.dismissReports(backend()))).toBe(403);
    loginAs(EMAIL.admin);
    await support.dismissReports(backend());
    expect(await support.reportedJobs()).toEqual([]);
    expect(jobByTitle('Développeur·se backend').status).toBe('PUBLISHED');
    expect(db.audit[0]).toMatchObject({ action: 'JOB_REPORTS_DISMISSED' });
    expect(await statusOf(support.dismissReports(backend()))).toBe(404);
  });
});
