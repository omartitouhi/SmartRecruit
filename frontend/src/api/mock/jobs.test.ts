import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, jobByTitle, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import type { JobSearchParams, JobCreateRequest } from '../jobs';
import { skillOf } from '../../lib/jobForm';
import { mockJobsApi as jobs } from './jobs';
import { coverBlobs, db } from './store';

const valid: JobCreateRequest = {
  title: 'Développeur Go',
  missions: 'Vous construisez nos services de paiement en Go.',
  requiredSkills: [skillOf('Go'), { name: 'PostgreSQL', mandatory: false, weight: 2, minLevel: 3 }],
  experienceLevel: 'INTERMEDIATE',
  contractType: 'CDI',
  location: 'Tunis',
};

beforeEach(resetDb);

describe('mock job search', () => {
  it('shows candidates only PUBLISHED offers', async () => {
    loginAs(EMAIL.candidate);
    const page = await jobs.search({ size: 50 });
    expect(page.content.length).toBeGreaterThan(0);
    expect(page.content.every((j) => j.status === 'PUBLISHED')).toBe(true);
    expect(page.content.some((j) => j.title.startsWith('Stage data analyst'))).toBe(false);
    expect(page.content.every((j) => j.applicationsCount === null)).toBe(true);
  });

  it('matches the keyword in the title or description only', async () => {
    loginAs(EMAIL.candidate);
    const byTitle = await jobs.search({ keyword: 'react' });
    expect(byTitle.content.map((j) => j.title)).toEqual([expect.stringContaining('React')]);
    const byDescription = await jobs.search({ keyword: 'huile d’olive' });
    expect(byDescription.content.length).toBeGreaterThan(0);
    // Skills and company names are not searched by keyword.
    expect((await jobs.search({ keyword: 'Terraform' })).totalElements).toBe(0);
    expect((await jobs.search({ keyword: 'Carthage Fret' })).totalElements).toBe(0);
  });

  it('keeps offers that need at least one of the requested skills', async () => {
    loginAs(EMAIL.candidate);
    const page = await jobs.search({ skills: ['terraform', 'GraphQL'] });
    expect(page.totalElements).toBeGreaterThan(1);
    expect(page.content.every((j) => j.requiredSkills.some((s) => ['terraform', 'graphql'].includes(s.name.toLowerCase())))).toBe(true);
  });

  it('filters by location, contract and level', async () => {
    loginAs(EMAIL.candidate);
    const page = await jobs.search({ location: 'sfax', contractType: 'CDI', experienceLevel: 'SENIOR' });
    expect(page.content.map((j) => j.title)).toEqual([expect.stringContaining('Data engineer')]);
  });

  it('caps the page size at 50 and paginates', async () => {
    loginAs(EMAIL.candidate);
    expect((await jobs.search({ size: 500 })).size).toBe(50);
    const first = await jobs.search({ size: 2, page: 0 });
    const second = await jobs.search({ size: 2, page: 1 });
    expect(first.totalPages).toBeGreaterThan(1);
    expect(first.content.map((j) => j.id)).not.toEqual(second.content.map((j) => j.id));
  });

  it('sorts by publication date, newest first', async () => {
    loginAs(EMAIL.candidate);
    const dates = (await jobs.search({ size: 50 })).content.map((j) => j.publishedAt ?? '');
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('gives a recruiter every status of their company, with application counts, for companyId=me', async () => {
    loginAs(EMAIL.recruiter);
    const page = await jobs.search({ companyId: 'me', size: 50 });
    expect(new Set(page.content.map((j) => j.status))).toEqual(new Set(['PUBLISHED', 'DRAFT', 'MODERATED']));
    const backend = page.content.find((j) => j.title.startsWith('Développeur·se backend'));
    expect(backend?.applicationsCount).toBe(6);
    expect(page.content.every((j) => j.companyId === page.content[0].companyId)).toBe(true);
  });

  it('filters companyId=me by status', async () => {
    loginAs(EMAIL.recruiter);
    const drafts = await jobs.search({ companyId: 'me', status: 'DRAFT' });
    expect(drafts.content.map((j) => j.status)).toEqual(['DRAFT']);
  });

  it('lets an admin see and filter every status, but refuses companyId=me to a candidate', async () => {
    loginAs(EMAIL.admin);
    expect((await jobs.search({ status: 'MODERATED' })).content).toHaveLength(1);
    expect((await jobs.search({ size: 50 })).content.some((j) => j.status === 'DRAFT')).toBe(true);
    loginAs(EMAIL.candidate);
    expect(await statusOf(jobs.search({ companyId: 'me' }))).toBe(403);
  });
});

describe('mock job detail', () => {
  it('hides a draft from candidates (404) but not from its company', async () => {
    const draft = jobByTitle('Stage data analyst');
    loginAs(EMAIL.candidate);
    expect(await statusOf(jobs.get(draft.id))).toBe(404);
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(jobs.get(draft.id))).toBe(404);
    loginAs(EMAIL.recruiter);
    expect((await jobs.get(draft.id)).title).toContain('Stage data analyst');
  });

  it('answers 404 for an unknown id', async () => {
    loginAs(EMAIL.candidate);
    expect(await statusOf(jobs.get('00000000-0000-0000-0000-000000000000'))).toBe(404);
  });
});

describe('mock job creation', () => {
  it('publishes immediately under the recruiter company', async () => {
    const recruiter = loginAs(EMAIL.recruiter);
    const created = await jobs.create(valid);
    expect(created.status).toBe('PUBLISHED');
    expect(created.publishedAt).not.toBeNull();
    expect(created.companyId).toBe(db.companies.find((c) => c.members.includes(recruiter.id))?.id);
    loginAs(EMAIL.candidate);
    expect((await jobs.search({ keyword: 'Go' })).content.map((j) => j.id)).toContain(created.id);
  });

  it('answers 403 when the recruiter has no company', async () => {
    loginAsNew('RECRUITER');
    expect(await statusOf(jobs.create(valid))).toBe(403);
  });

  it('answers 403 to a candidate', async () => {
    loginAs(EMAIL.candidate);
    expect(await statusOf(jobs.create(valid))).toBe(403);
  });

  it('answers 400 with a message per invalid field', async () => {
    loginAs(EMAIL.recruiter);
    const error = await jobs
      .create({ ...valid, title: ' ', missions: 'trop court', requiredSkills: [], location: '' })
      .catch((e) => e as { status: number; fieldErrors: Record<string, string> });
    expect(error).toMatchObject({ status: 400 });
    expect(Object.keys((error as { fieldErrors: object }).fieldErrors).sort()).toEqual([
      'location',
      'missions',
      'requiredSkills',
      'title',
    ]);
  });

  it('rejects more than 50 skills and skills over 100 characters', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(jobs.create({ ...valid, requiredSkills: Array.from({ length: 51 }, (_, i) => skillOf(`s${i}`)) }))).toBe(400);
    expect(await statusOf(jobs.create({ ...valid, requiredSkills: [skillOf('x'.repeat(101))] }))).toBe(400);
  });
});

describe('mock enriched offers', () => {
  const errorsOf = async (extra: Partial<JobCreateRequest>) => {
    const error = await jobs.create({ ...valid, ...extra }).then(
      () => ({ fieldErrors: {} }),
      (e) => e as { fieldErrors: Record<string, string> },
    );
    return Object.keys(error.fieldErrors);
  };
  beforeEach(() => void loginAs(EMAIL.recruiter));

  it('stores languages and education, and rejects unknown levels (BE-JOB-20)', async () => {
    const requiredLanguages = [{ language: 'Anglais', minLevel: 'B2' as const }];
    expect(await jobs.create({ ...valid, requiredLanguages, minEducation: 'BAC_5' })).toMatchObject({ requiredLanguages, minEducation: 'BAC_5' });
    expect(await jobs.create(valid)).toMatchObject({ requiredLanguages: [], minEducation: null });
    expect(await errorsOf({ requiredLanguages: [{ language: ' ', minLevel: 'B3' as 'B2' }] })).toEqual([
      'requiredLanguages[0].language',
      'requiredLanguages[0].minLevel',
    ]);
    expect(await errorsOf({ requiredLanguages: Array.from({ length: 11 }, (_, i) => ({ language: `L${i}`, minLevel: 'A1' as const })) })).toEqual([
      'requiredLanguages',
    ]);
    const twice = ['Anglais', 'anglais '].map((language) => ({ language, minLevel: 'B2' as const }));
    expect(await errorsOf({ requiredLanguages: twice })).toEqual(['requiredLanguages']);
    expect((await jobs.search({ category: 'MAGIC' as 'IT' })).content).toEqual([]);
    expect(await errorsOf({ minEducation: 'BAC_9' as 'BAC_8' })).toEqual(['minEducation']);
  });

  it('accepts a duration only for a fixed term, on the merged state of a patch (BE-JOB-21)', async () => {
    const internship = await jobs.create({ ...valid, contractType: 'STAGE', durationMonths: 6, startDate: '2027-02-01' });
    expect(internship).toMatchObject({ durationMonths: 6, startDate: '2027-02-01' });
    expect(await errorsOf({ durationMonths: 6 })).toEqual(['durationMonths']);
    expect(await errorsOf({ contractType: 'CDD', durationMonths: 61 })).toEqual(['durationMonths']);
    expect(await errorsOf({ startDate: 'demain' })).toEqual(['startDate']);
    expect(await statusOf(jobs.update(internship.id, { contractType: 'CDI' }))).toBe(400);
    expect(await jobs.update(internship.id, { contractType: 'CDI', durationMonths: null })).toMatchObject({ contractType: 'CDI', durationMonths: null });
  });

  it('stores a category and cleaned tags (BE-JOB-23)', async () => {
    const created = await jobs.create({ ...valid, category: 'DATA', tags: [' Cloud ', 'cloud', 'IA'] });
    expect(created).toMatchObject({ category: 'DATA', tags: ['Cloud', 'IA'] });
    expect((await jobs.update(created.id, { tags: ['a', 'A'] })).tags).toEqual(['a']);
    expect(await errorsOf({ category: 'MAGIC' as 'IT', tags: ['x'.repeat(31)] })).toEqual(['category', 'tags']);
    expect(await errorsOf({ tags: ['1', '2', '3', '4', '5', '6'] })).toEqual(['tags']);
  });

  it('filters by category, tag, language and benefit, ignoring the case (BE-JOB-23)', async () => {
    const tag = 'filtre-test';
    const plain = await jobs.create({ ...valid, category: 'HR', tags: [tag] });
    const spoken = await jobs.create({ ...valid, category: 'DATA', tags: [tag], requiredLanguages: [{ language: 'Allemand', minLevel: 'A2' }] });
    loginAs(EMAIL.candidate);
    const ids = async (params: JobSearchParams) => (await jobs.search({ tag: tag.toUpperCase(), ...params })).content.map((j) => j.id).sort();
    expect(await ids({})).toEqual([plain.id, spoken.id].sort());
    expect(await ids({ category: 'HR' })).toEqual([plain.id]);
    expect(await ids({ language: 'allemand' })).toEqual([spoken.id]);
    // Neither offer has benefits of its own: those of the company apply.
    expect(await ids({ benefit: 'mutuelle' })).toHaveLength(2);
    expect(await ids({ benefit: 'mutu' })).toEqual([]);
  });

  it('keeps, serves and removes a cover (BE-JOB-24)', async () => {
    const png = (size = 4, type = 'image/png') => new File([new Uint8Array(size)], 'c.png', { type });
    const { id } = await jobs.create({ ...valid, benefits: ['Mutuelle', ' mutuelle'] });
    expect(await statusOf(jobs.uploadCover(id, png(4, 'image/svg+xml')))).toBe(400);
    expect(await statusOf(jobs.uploadCover(id, png(0)))).toBe(400);
    expect(await statusOf(jobs.uploadCover(id, png(2 * 1024 * 1024 + 1)))).toBe(413);

    const { coverUrl, benefits } = await jobs.uploadCover(id, png());
    expect(coverUrl).toMatch(new RegExp(`^/api/v1/jobs/${id}/cover\\?v=`));
    expect(benefits).toEqual(['Mutuelle']);
    expect((await jobs.getCover({ id, coverUrl })).size).toBe(4);
    coverBlobs.clear(); // after a reload: a small image comes back from the storage
    expect(await jobs.getCover({ id, coverUrl })).toMatchObject({ size: 4, type: 'image/png' });
    const copy = await jobs.duplicate(id);
    expect(copy.coverUrl).toContain(`/jobs/${copy.id}/cover`);
    expect((await jobs.getCover(copy)).size).toBe(4);

    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(jobs.uploadCover(id, png()))).toBe(403);
    loginAs(EMAIL.recruiter);
    await jobs.removeCover(id);
    expect((await jobs.get(id)).coverUrl).toBeNull();
    expect(await statusOf(jobs.getCover({ id, coverUrl }))).toBe(404);
  });

  it('fills the stage of the recruitment steps and checks them (BE-JOB-22)', async () => {
    const step = (name: string) => ({ name, duration: null });
    const created = await jobs.create({ ...valid, recruitmentSteps: [step('CV'), step('Entretien'), step('Offre')] });
    expect(created.recruitmentSteps?.map((s) => s.stage)).toEqual(['IN_REVIEW', 'INTERVIEW', 'ACCEPTED']);
    const patched = await jobs.update(created.id, { recruitmentSteps: [{ ...step('Seule'), stage: 'INTERVIEW' }] });
    expect(patched.recruitmentSteps).toEqual([{ name: 'Seule', duration: null, stage: 'INTERVIEW' }]);
    expect(await errorsOf({ recruitmentSteps: Array.from({ length: 7 }, () => step('x')) })).toEqual(['recruitmentSteps']);
    expect(await errorsOf({ recruitmentSteps: [{ name: ' ', duration: 'x'.repeat(61), stage: 'RECEIVED' as 'INTERVIEW' }] })).toEqual([
      'recruitmentSteps[0].name',
      'recruitmentSteps[0].duration',
      'recruitmentSteps[0].stage',
    ]);
  });
});

describe('mock job update', () => {
  it('patches only the given fields and bumps updatedAt', async () => {
    loginAs(EMAIL.recruiter);
    const job = jobByTitle('Développeur·se backend');
    const before = job.updatedAt;
    const updated = await jobs.update(job.id, { title: 'Backend Java confirmé' });
    expect(updated.title).toBe('Backend Java confirmé');
    expect(updated.location).toBe(job.location);
    expect(updated.updatedAt > before).toBe(true);
  });

  it('answers 403 for another company, 409 for a closed or moderated offer, 400 for a bad field', async () => {
    const job = jobByTitle('Développeur·se backend');
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(jobs.update(job.id, { title: 'x' }))).toBe(403);
    loginAs(EMAIL.recruiter);
    expect(await statusOf(jobs.update(job.id, { missions: 'court' }))).toBe(400);
    await jobs.updateStatus(job.id, 'CLOSED');
    expect(await statusOf(jobs.update(job.id, { title: 'x' }))).toBe(409);
    expect(await statusOf(jobs.update(jobByTitle('Responsable exploitation').id, { title: 'x' }))).toBe(409);
  });
});

describe('mock job status', () => {
  it('allows DRAFT→PUBLISHED, PUBLISHED→CLOSED and CLOSED→PUBLISHED', async () => {
    loginAs(EMAIL.recruiter);
    const draft = jobByTitle('Stage data analyst');
    expect((await jobs.updateStatus(draft.id, 'PUBLISHED')).publishedAt).not.toBeNull();
    expect((await jobs.updateStatus(draft.id, 'CLOSED')).status).toBe('CLOSED');
    expect((await jobs.updateStatus(draft.id, 'PUBLISHED')).status).toBe('PUBLISHED');
  });

  it('removes a closed offer from candidate search', async () => {
    loginAs(EMAIL.recruiter);
    const job = jobByTitle('Développeur·se front-end');
    await jobs.updateStatus(job.id, 'CLOSED');
    loginAs(EMAIL.candidate);
    expect((await jobs.search({ size: 50 })).content.map((j) => j.id)).not.toContain(job.id);
  });

  it('answers 400 for any other transition', async () => {
    loginAs(EMAIL.recruiter);
    const published = jobByTitle('Développeur·se backend');
    expect(await statusOf(jobs.updateStatus(published.id, 'DRAFT'))).toBe(400);
    expect(await statusOf(jobs.updateStatus(published.id, 'PUBLISHED'))).toBe(400);
    expect(await statusOf(jobs.updateStatus(published.id, 'MODERATED'))).toBe(400);
  });

  it('answers 403 for a moderated offer, another company or a non-recruiter', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(jobs.updateStatus(jobByTitle('Responsable exploitation').id, 'PUBLISHED'))).toBe(403);
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(jobs.updateStatus(jobByTitle('Développeur·se backend').id, 'CLOSED'))).toBe(403);
    loginAs(EMAIL.admin);
    expect(await statusOf(jobs.updateStatus(jobByTitle('Développeur·se backend').id, 'CLOSED'))).toBe(403);
  });
});
