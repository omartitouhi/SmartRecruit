import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, jobByTitle, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { mockCvImportsApi as imports } from './cvImports';

const pdf = (name: string, content = 'cv') => new File([content], name, { type: 'application/pdf' });

beforeEach(() => {
  resetDb();
  loginAs(EMAIL.recruiter);
});

describe('mock CV import (AI-IMPORT-01)', () => {
  it('creates, updates and spots the same file', async () => {
    const first = await imports.upload(pdf('CV_amira_ben-salah.pdf'));
    expect(first).toMatchObject({ outcome: 'CREATED', profile: { fullName: 'Amira Ben Salah', score: null } });
    expect((await imports.upload(pdf('CV_amira_ben-salah.pdf'))).outcome).toBe('DUPLICATE');
    expect((await imports.upload(pdf('amira ben salah 2025.pdf', 'newer'))).outcome).toBe('UPDATED');
    expect(await imports.list()).toHaveLength(1);
    await imports.correct(first.profile.id, { fullName: 'Amira B.', email: null, phone: '71 000 000' });
    await imports.upload(pdf('amira b.pdf'));
    expect((await imports.list()).filter((p) => p.phone)).toHaveLength(1);
    await imports.remove(first.profile.id);
    expect(await imports.list()).toHaveLength(1);
    expect(await statusOf(imports.correct(first.profile.id, { fullName: 'x', email: null, phone: null }))).toBe(404);
  });

  it('ranks for an offer of the company only', async () => {
    for (const name of ['sami.pdf', 'leila haddad.pdf', 'omar k.pdf', 'cv.pdf']) await imports.upload(pdf(name));
    const job = jobByTitle('Développeur·se backend');
    const scores = (await imports.list(job.id)).map((p) => p.score!);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    loginAs(EMAIL.otherRecruiter);
    expect(await imports.list()).toEqual([]);
    expect(await statusOf(imports.list(job.id))).toBe(403);
  });

  it('refuses other formats, empty files and a recruiter without a company', async () => {
    expect(await statusOf(imports.upload(new File(['x'], 'a.txt', { type: 'text/plain' })))).toBe(422);
    expect(await statusOf(imports.upload(pdf('a.pdf', '')))).toBe(422);
    loginAsNew('RECRUITER');
    expect(await statusOf(imports.list())).toBe(403);
  });
});
