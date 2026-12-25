import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, resetDb, statusOf } from '../../test/mockDb';
import { mockCompaniesApi as companies } from './companies';
import { mockJobsApi as jobs } from './jobs';
import { mockReviewsApi as reviews } from './reviews';
import { db } from './store';

const RATINGS = { PROCESS: 5, COMMUNICATION: 3, TRANSPARENCY: 4, WELCOME: 4 };
const review = { ratings: RATINGS, comment: 'Clair et rapide.' };
const mine = (status: string) => {
  const me = db.accounts.find((a) => a.email === EMAIL.candidate)!;
  return db.applications.find((a) => a.candidateId === me.id && a.status === status)!;
};
const FRET = () => db.companies[0];
const png = (size = 10) => new File([new Uint8Array(size)], 'p.png', { type: 'image/png' });

beforeEach(resetDb);

describe('mock reviews (BE-COMP-06)', () => {
  it('publishes a review once an admin accepts it, and traces a hidden one', async () => {
    const application = mine('REJECTED');
    const companyId = db.jobs.find((j) => j.id === application.jobId)!.companyId;
    loginAs(EMAIL.candidate);
    expect(await statusOf(reviews.post(mine('INTERVIEW').id, review))).toBe(403);
    expect(await statusOf(reviews.post(application.id, { ...review, ratings: { ...RATINGS, WELCOME: 6 } }))).toBe(400);
    expect(await statusOf(reviews.post(application.id, { ...review, comment: ' ' }))).toBe(400);
    const posted = await reviews.post(application.id, review);
    expect(posted.status).toBe('PENDING');
    expect(await statusOf(reviews.post(application.id, review))).toBe(409);
    expect((await reviews.ofCompany(companyId)).count).toBe(0);
    expect(await statusOf(reviews.queue('PENDING'))).toBe(403);

    loginAs(EMAIL.admin);
    expect((await reviews.queue('PENDING')).content.map((r) => r.id)).toContain(posted.id);
    await reviews.moderate(posted.id, 'PUBLISHED');
    const published = await reviews.ofCompany(companyId);
    expect(published).toMatchObject({ count: 1, overallAverage: 4 });
    expect(JSON.stringify(published)).not.toContain(application.candidateId);

    loginAs(EMAIL.recruiter);
    await reviews.report(posted.id, 'Hors sujet');
    loginAs(EMAIL.admin);
    expect((await reviews.queue('REPORTED')).content[0]).toMatchObject({ id: posted.id, reportReason: 'Hors sujet' });
    await reviews.moderate(posted.id, 'HIDDEN', 'Hors sujet');
    expect(db.audit[0]).toMatchObject({ action: 'COMPANY_REVIEW_HIDDEN', resourceId: posted.id });
    loginAs(EMAIL.candidate);
    expect((await reviews.mine())[0]).toMatchObject({ status: 'HIDDEN', moderationReason: 'Hors sujet' });
  });
});

describe('mock company page (BE-COMP-11 to 16)', () => {
  it('saves the page under the catalogue names and refuses invalid fields', async () => {
    loginAs(EMAIL.recruiter);
    const saved = await companies.update(FRET().id, { brandColor: '#AABBCC', technologies: ['java', 'JAVA', 'Cobol'], tagline: ' ', socialLinks: { x: '' } });
    expect(saved).toMatchObject({ brandColor: '#aabbcc', technologies: ['Java', 'Cobol'], tagline: null, socialLinks: {} });
    expect(await statusOf(companies.update(FRET().id, { brandColor: 'bleu' }))).toBe(400);
    expect(await statusOf(companies.update(FRET().id, { website: 'http://x.tn' }))).toBe(400);
  });

  it('keeps at most 10 photos, in the chosen order', async () => {
    loginAs(EMAIL.recruiter);
    const id = FRET().id;
    const [first, second] = FRET().photos!;
    expect((await companies.reorderPhotos(id, [second.id, first.id])).map((p) => p.id)).toEqual([second.id, first.id]);
    expect(await statusOf(companies.reorderPhotos(id, [first.id, first.id]))).toBe(400);
    expect(await statusOf(companies.addPhoto(id, new File(['x'], 'a.svg', { type: 'image/svg+xml' })))).toBe(400);
    expect(await statusOf(companies.addPhoto(id, png(2 * 1024 * 1024 + 1)))).toBe(413);
    for (let i = 2; i < 10; i++) await companies.addPhoto(id, png());
    expect(await statusOf(companies.addPhoto(id, png()))).toBe(409);
    await companies.deletePhoto(id, first.id);
    expect(FRET().photos).toHaveLength(9);
    expect(await statusOf(companies.deletePhoto(id, first.id))).toBe(404);
  });

  it('fills the location of an offer from its site, which cannot be deleted while published', async () => {
    loginAs(EMAIL.recruiter);
    const company = FRET();
    const site = await companies.addSite(company.id, { name: 'Sfax', address: 'Route de Tunis', city: 'Sfax' });
    const offer = db.jobs.find((j) => j.companyId === company.id && j.status === 'PUBLISHED')!;
    expect(await jobs.update(offer.id, { siteId: site.id })).toMatchObject({ siteId: site.id, location: 'Route de Tunis, Sfax' });
    expect(await statusOf(companies.deleteSite(company.id, site.id))).toBe(409);
    expect(await statusOf(jobs.update(offer.id, { siteId: 'ailleurs' }))).toBe(400);
    expect(await jobs.update(offer.id, { location: 'Gabès' })).toMatchObject({ siteId: null, location: 'Gabès' });
    await companies.updateSite(company.id, site.id, { name: 'Sfax', address: 'Port', city: 'Sfax' });
    expect(await statusOf(companies.updateSite(company.id, site.id, { name: '', address: '', city: '' }))).toBe(400);
    await companies.deleteSite(company.id, site.id);
    expect(company.sites?.some((s) => s.id === site.id)).toBe(false);
  });

  it('lets a visitor read a published offer and a company, nothing else (BE-JOB-08)', async () => {
    const offer = db.jobs.find((j) => j.status === 'PUBLISHED')!;
    expect(await jobs.get(offer.id)).toMatchObject({ id: offer.id, applicationsCount: null, moderationReason: null, saved: null });
    expect((await companies.get(offer.companyId)).id).toBe(offer.companyId);
    expect(await statusOf(jobs.get(db.jobs.find((j) => j.status === 'DRAFT')!.id))).toBe(404);
    expect((await jobs.search({ status: 'DRAFT' })).content.every((j) => j.status === 'PUBLISHED')).toBe(true);
    expect(await statusOf(jobs.search({ companyId: 'me' }))).toBe(401);
    expect(await statusOf(reviews.ofCompany(offer.companyId))).toBe(401);
  });
});
