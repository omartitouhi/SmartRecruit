import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, jobByTitle, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import type { JobSearchParams, JobCreateRequest } from '../jobs';
import { skillOf } from '../../lib/jobForm';
import { mockTestsApi as tests } from './jobExtras';
import { MAX_SAVED_JOBS, mockJobsApi as jobs } from './jobs';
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

  it('counts the offers by city, contract and level, leaving out the filter on each (BE-OPS-15)', async () => {
    loginAs(EMAIL.candidate);
    const all = await jobs.facets({});
    const total = (await jobs.search({ size: 1 })).totalElements;
    expect(all.contractTypes.reduce((sum, f) => sum + f.count, 0)).toBe(total);
    const [first] = all.locations;
    const inCity = await jobs.facets({ location: first.value });
    expect(inCity.locations).toEqual(all.locations);
    expect(inCity.contractTypes.reduce((sum, f) => sum + f.count, 0)).toBe(first.count);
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

describe('mock scheduled publication (BE-JOB-14)', () => {
  const inDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString();

  it('waits as a draft, then goes online when its date has come', async () => {
    loginAs(EMAIL.recruiter);
    const job = await jobs.create({ ...valid, publishAt: inDays(2) });
    expect(job).toMatchObject({ status: 'DRAFT', publishedAt: null });
    db.jobs.find((j) => j.id === job.id)!.publishAt = inDays(-1);
    expect(await jobs.get(job.id)).toMatchObject({ status: 'PUBLISHED', publishAt: null, publishedAt: expect.any(String) });
  });

  it('loses its date but stays a draft over the free quota or past its deadline', async () => {
    loginAs(EMAIL.otherRecruiter);
    const over = await jobs.create({ ...valid, publishAt: inDays(2) });
    await jobs.create(valid);
    db.jobs.find((j) => j.id === over.id)!.publishAt = inDays(-1);
    expect(await jobs.get(over.id)).toMatchObject({ status: 'DRAFT', publishAt: null });
    loginAs(EMAIL.recruiter);
    const late = await jobs.create({ ...valid, publishAt: inDays(2) });
    Object.assign(db.jobs.find((j) => j.id === late.id)!, { publishAt: inDays(-1), applicationDeadline: inDays(-1).slice(0, 10) });
    expect(await jobs.get(late.id)).toMatchObject({ status: 'DRAFT', publishAt: null });
  });

  it('can only be planned on a draft, in the future and before the deadline (400)', async () => {
    loginAs(EMAIL.recruiter);
    const draft = jobByTitle('Stage data analyst');
    const issue = async (id: string, patch: Partial<JobCreateRequest>) => Object.keys((await jobs.update(id, patch).catch((e) => e)).fieldErrors ?? {});
    expect(await issue(jobByTitle('Développeur·se backend').id, { publishAt: inDays(2) })).toEqual(['publishAt']);
    expect(await issue(draft.id, { publishAt: inDays(-1) })).toEqual(['publishAt']);
    expect(await issue(draft.id, { publishAt: inDays(5), applicationDeadline: inDays(2).slice(0, 10) })).toEqual(['applicationDeadline']);
    expect(await issue(draft.id, { publishAt: inDays(5) })).toEqual([]);
    expect(await issue(draft.id, { publishAt: null })).toEqual([]);
  });
});

describe('mock quota of the free plan (BE-SUB-01)', () => {
  it('answers 402 for a 4th online offer, whatever the way to publish it', async () => {
    loginAs(EMAIL.otherRecruiter);
    await jobs.create(valid);
    expect(await statusOf(jobs.create(valid))).toBe(402);
    const copy = await jobs.duplicate(jobByTitle('Data engineer').id);
    expect(await statusOf(jobs.updateStatus(copy.id, 'PUBLISHED'))).toBe(402);
    await jobs.updateStatus(jobByTitle('Data engineer').id, 'CLOSED');
    expect((await jobs.updateStatus(copy.id, 'PUBLISHED')).status).toBe('PUBLISHED');
  });
});

describe('mock approval by an owner (BE-JOB-15)', () => {
  const asMember = () => {
    const company = db.companies[0];
    const member = db.accounts.find((a) => a.email === 'new-recruiter@demo.tn') ? loginAs('new-recruiter@demo.tn') : loginAsNew('RECRUITER');
    company.owners ??= [...company.members];
    if (!company.members.includes(member.id)) company.members.push(member.id);
    company.jobApprovalRequired = true;
  };
  const submitted = async (request: Partial<JobCreateRequest> = {}) => {
    asMember();
    return jobs.create({ ...valid, ...request });
  };

  it('keeps the offer of a member as a draft until an owner publishes it', async () => {
    const job = await submitted();
    expect(job).toMatchObject({ status: 'DRAFT', pendingApproval: true });
    expect(await statusOf(jobs.pendingApproval())).toBe(403);
    expect(await statusOf(jobs.decideApproval(job.id, true))).toBe(403);
    loginAs(EMAIL.recruiter);
    expect((await jobs.pendingApproval()).map((j) => j.id)).toEqual([job.id]);
    expect(await jobs.decideApproval(job.id, true)).toMatchObject({ status: 'PUBLISHED', pendingApproval: false });
    expect(await statusOf(jobs.decideApproval(job.id, true))).toBe(409);
  });

  it('sends it back with a reason of at most 500 characters, and it can be submitted again', async () => {
    const job = await submitted({ publishAt: new Date(Date.now() + 86400000).toISOString() });
    loginAs(EMAIL.recruiter);
    expect(await statusOf(jobs.decideApproval(job.id, false, ' '))).toBe(400);
    expect(await statusOf(jobs.decideApproval(job.id, false, 'x'.repeat(501)))).toBe(400);
    expect(await jobs.decideApproval(job.id, false, ' Salaire ')).toMatchObject({ status: 'DRAFT', approvalRefusal: 'Salaire', publishAt: null });
    asMember();
    expect(await jobs.updateStatus(job.id, 'PUBLISHED')).toMatchObject({ status: 'DRAFT', pendingApproval: true, approvalRefusal: null });
  });

  it('keeps the planned date of an approved offer and asks again when a member plans a draft', async () => {
    const publishAt = new Date(Date.now() + 86400000).toISOString();
    const job = await submitted({ publishAt });
    loginAs(EMAIL.recruiter);
    expect(await jobs.decideApproval(job.id, true)).toMatchObject({ status: 'DRAFT', pendingApproval: false, publishAt });
    asMember();
    expect((await jobs.update(job.id, { title: 'Autre' })).pendingApproval).toBe(true);
  });

  it('asks again when a member changes the cover or the test of an approved scheduled offer', async () => {
    const job = await submitted({ publishAt: new Date(Date.now() + 86400000).toISOString() });
    const test = { durationMinutes: 20, passScore: 60, skill: null, questions: [{ text: 'Q', options: ['a', 'b'], correct: 0 }] };
    const waitsAfter = async (change: () => Promise<unknown>) => {
      loginAs(EMAIL.recruiter);
      if (db.jobs.find((j) => j.id === job.id)!.pendingApproval) await jobs.decideApproval(job.id, true);
      asMember();
      await change();
      return db.jobs.find((j) => j.id === job.id)!.pendingApproval;
    };
    expect(await waitsAfter(() => jobs.removeCover(job.id))).toBe(false);
    expect(await waitsAfter(() => jobs.uploadCover(job.id, new File(['img'], 'c.png', { type: 'image/png' })))).toBe(true);
    expect(await waitsAfter(() => jobs.removeCover(job.id))).toBe(true);
    expect(await waitsAfter(() => tests.save(job.id, test))).toBe(true);
    expect(await waitsAfter(() => tests.save(job.id, test))).toBe(false);
    expect(await waitsAfter(() => tests.remove(job.id))).toBe(true);
  });

  it('cannot approve an offer past its deadline (409)', async () => {
    const job = await submitted();
    db.jobs.find((j) => j.id === job.id)!.applicationDeadline = '2026-01-01';
    loginAs(EMAIL.recruiter);
    expect(await statusOf(jobs.decideApproval(job.id, true))).toBe(409);
  });
});

describe('mock copy and removal of an offer', () => {
  it('keeps the suffix of a copy when the title is as long as allowed', async () => {
    loginAs(EMAIL.recruiter);
    const source = jobByTitle('Développeur·se backend');
    source.title = 'x'.repeat(255);
    const { title } = await jobs.duplicate(source.id);
    expect(title).toHaveLength(255);
    expect(title.endsWith('x (copie)')).toBe(true);
  });

  it('copies the cover with the offer', async () => {
    loginAs(EMAIL.recruiter);
    const source = jobByTitle('Développeur·se backend');
    await jobs.uploadCover(source.id, new File(['img'], 'c.png', { type: 'image/png' }));
    const copy = await jobs.duplicate(source.id);
    expect(copy.coverUrl).toContain(copy.id);
    expect(await (await jobs.getCover(copy)).text()).toBe('img');
  });

  it('removes a draft with its test, never a published offer (409)', async () => {
    loginAs(EMAIL.recruiter);
    const draft = jobByTitle('Stage data analyst');
    db.tests[draft.id] = { durationMinutes: 1, passScore: 1, skill: null, questions: [] };
    await jobs.remove(draft.id);
    expect(await statusOf(jobs.get(draft.id))).toBe(404);
    expect(db.tests).toEqual({});
    expect(await statusOf(jobs.remove(jobByTitle('Développeur·se backend').id))).toBe(409);
    expect(await statusOf(jobs.remove(jobByTitle('Data engineer').id))).toBe(403);
  });
});

describe('mock rules of the offer fields', () => {
  const issues = async (patch: Partial<JobCreateRequest>) => {
    loginAs(EMAIL.recruiter);
    const error = await jobs.create({ ...valid, ...patch }).catch((e) => e);
    return Object.keys(error.fieldErrors ?? {});
  };
  const question = { text: 'Permis ?', type: 'YES_NO' as const, options: [], required: true, expectedAnswer: null };
  const choice = { ...question, type: 'CHOICE' as const };

  it.each<[string, Partial<JobCreateRequest>, string]>([
    ['a title over 255 characters', { title: 'x'.repeat(256) }, 'title'],
    ['a location over 255 characters', { location: 'x'.repeat(256) }, 'location'],
    ['an offer over 20 000 characters in all', { missions: 'x'.repeat(19_990), profile: 'x'.repeat(100) }, 'missions'],
    ['a weight over 5', { requiredSkills: [{ name: 'Go', mandatory: true, weight: 6 }] }, 'requiredSkills'],
    ['no mandatory skill', { requiredSkills: [{ name: 'Go', mandatory: false, weight: 3 }] }, 'requiredSkills'],
    ['an unknown work mode', { workMode: 'MOON' as never }, 'workMode'],
    ['a negative salary', { salaryMin: -1 }, 'salaryMin'],
    ['a fractional salary', { salaryMax: 1.5 }, 'salaryMax'],
    ['an unreadable deadline', { applicationDeadline: 'demain' }, 'applicationDeadline'],
    ['an unreadable start date', { startDate: '2027-13-40' }, 'startDate'],
    ['a duration over 60 months', { contractType: 'CDD', durationMonths: 61 }, 'durationMonths'],
    ['the same language twice', { requiredLanguages: [{ language: 'Anglais', minLevel: 'B2' }, { language: 'anglais', minLevel: 'C1' }] }, 'requiredLanguages'],
    ['11 languages', { requiredLanguages: Array.from({ length: 11 }, (_, i) => ({ language: `l${i}`, minLevel: 'B2' as const })) }, 'requiredLanguages'],
    ['an unknown category', { category: 'MOON' as never }, 'category'],
    ['6 tags', { tags: ['a', 'b', 'c', 'd', 'e', 'f'] }, 'tags'],
    ['a benefit too long', { benefits: ['x'.repeat(500)] }, 'benefits'],
    ['6 questions', { screeningQuestions: Array.from({ length: 6 }, () => question) }, 'screeningQuestions'],
    ['a blank question', { screeningQuestions: [{ ...question, text: ' ' }] }, 'screeningQuestions[0].text'],
    ['a question over 300 characters', { screeningQuestions: [{ ...question, text: 'x'.repeat(301) }] }, 'screeningQuestions[0].text'],
    ['a choice between identical answers', { screeningQuestions: [{ ...choice, options: ['a', 'A'] }] }, 'screeningQuestions[0].options'],
    ['a choice over 150 characters', { screeningQuestions: [{ ...choice, options: ['a', 'x'.repeat(151)] }] }, 'screeningQuestions[0].options'],
    ['an expected answer that is not proposed', { screeningQuestions: [{ ...choice, options: ['a', 'b'], expectedAnswer: 'c' }] }, 'screeningQuestions[0].expectedAnswer'],
    ['an expected answer to a free question', { screeningQuestions: [{ ...question, type: 'TEXT', expectedAnswer: 'YES' }] }, 'screeningQuestions[0].expectedAnswer'],
    ['a contact from another company (BE-JOB-16)', { contactRecruiterId: 'stranger' }, 'contactRecruiterId'],
    ['a site of another company (BE-COMP-13)', { siteId: 'stranger' }, 'siteId'],
  ])('refuses %s (400)', async (_label, patch, field) => {
    expect(await issues(patch)).toEqual([field]);
  });

  it('stores the questions cleaned, with an id, and keeps the expected answers within the company', async () => {
    loginAs(EMAIL.recruiter);
    const screeningQuestions = [{ ...question, text: ' Permis ? ', expectedAnswer: 'YES' }, { ...choice, options: [' a ', 'b'] }];
    const job = await jobs.create({ ...valid, screeningQuestions });
    expect(job.screeningQuestions).toMatchObject([{ id: expect.any(String), text: 'Permis ?' }, { options: ['a', 'b'] }]);
    const [first] = job.screeningQuestions!;
    expect((await jobs.update(job.id, { screeningQuestions: [first] })).screeningQuestions![0].id).toBe(first.id);
    expect((await jobs.get(job.id)).screeningQuestions![0].expectedAnswer).toBe('YES');
    loginAs(EMAIL.candidate);
    expect((await jobs.get(job.id)).screeningQuestions![0].expectedAnswer).toBeNull();
  });

  it('follows the address of a site, until the location is typed by hand (BE-COMP-13)', async () => {
    loginAs(EMAIL.recruiter);
    const site = db.companies[0].sites![1];
    const job = await jobs.create({ ...valid, siteId: site.id });
    expect(job.location).toContain(site.city);
    expect(await jobs.update(job.id, { siteId: db.companies[0].sites![0].id })).toMatchObject({ location: expect.stringContaining('Tunis') });
    expect(await jobs.update(job.id, { location: 'Sousse' })).toMatchObject({ location: 'Sousse', siteId: null });
    expect((await jobs.update(job.id, { profile: ' ' })).profile).toBeNull();
  });
});

describe('mock recommendations and favourites', () => {
  it('ranks the offers for the candidate, and needs a profile', async () => {
    loginAs(EMAIL.candidate);
    const list = await jobs.recommendations(3);
    expect(list.length).toBeLessThanOrEqual(3);
    expect(list.map((j) => j.score)).toEqual(list.map((j) => j.score).sort((a, b) => b - a));
    loginAsNew('CANDIDATE');
    expect(await jobs.recommendations()).toEqual([]);
  });

  it('stops at 200 favourites (409)', async () => {
    const { id } = loginAs(EMAIL.candidate);
    db.savedJobs = Array.from({ length: MAX_SAVED_JOBS }, (_, i) => ({ candidateId: id, jobId: `j${i}`, savedAt: '2026-10-01T00:00:00Z' }));
    expect(await statusOf(jobs.save(jobByTitle('Développeur·se backend').id))).toBe(409);
  });
});
