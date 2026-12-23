import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { tokenStore } from '../client';
import { mockPortfolioApi as portfolios } from './portfolio';
import { db } from './store';

const project = { title: 'API', description: null, url: null, technologies: ['Java'] };

beforeEach(resetDb);

describe('mock portfolio (BE-USER-07)', () => {
  it('starts from an unpublished draft named after the candidate, stored only once saved', async () => {
    const { id } = loginAs(EMAIL.candidate);
    const draft = await portfolios.mine();
    expect(draft).toMatchObject({ slug: `amira-trabelsi-${id.slice(0, 4)}`, published: false });
    expect(db.portfolios).toEqual({});
    await portfolios.save({ ...draft, slug: 'amira', projects: [project] });
    expect(await portfolios.mine()).toMatchObject({ slug: 'amira', projects: [project] });
  });

  it('shows visitors the shared sections only, and only once published', async () => {
    loginAs(EMAIL.candidate);
    const draft = { ...(await portfolios.mine()), slug: 'amira' };
    await portfolios.save(draft);
    tokenStore.clear();
    expect(await statusOf(portfolios.publicPage('amira'))).toBe(404);

    loginAs(EMAIL.candidate);
    await portfolios.save({ ...draft, published: true, sections: ['SKILLS', 'LOCATION'] });
    tokenStore.clear();
    const page = await portfolios.publicPage('amira');
    expect(page).toMatchObject({ firstName: 'Amira', location: 'Tunis', about: null, experiences: null, education: null, languages: null, certifications: null });
    expect(page.skills).toContain('Java');
    expect(JSON.stringify(page)).not.toContain('@demo.tn');
  });

  it('shares nothing missing from an older profile as an empty value', async () => {
    const { id } = loginAs(EMAIL.candidate);
    await portfolios.save({ ...(await portfolios.mine()), slug: 'amira', published: true, sections: ['ABOUT', 'CERTIFICATIONS'] });
    Object.assign(db.profiles.find((p) => p.id === id)!, { headline: undefined, about: undefined, certifications: undefined });
    expect(await portfolios.publicPage('amira')).toMatchObject({ headline: null, about: null, certifications: [] });
    db.profiles = db.profiles.filter((p) => p.id !== id);
    expect(await statusOf(portfolios.publicPage('amira'))).toBe(404);
  });

  it('refuses a bad address or link and too many projects (400), and an address already taken (409)', async () => {
    loginAs(EMAIL.candidate);
    const draft = await portfolios.mine();
    const error = await portfolios
      .save({ ...draft, slug: 'É', githubUrl: 'http://github.com/a', projects: Array.from({ length: 21 }, () => project) })
      .catch((e) => e);
    expect(error.status).toBe(400);
    expect(Object.keys(error.fieldErrors).sort()).toEqual(['githubUrl', 'projects', 'slug']);
    await portfolios.save({ ...draft, slug: 'dev' });
    await portfolios.save({ ...draft, slug: 'dev', published: true });
    loginAs(EMAIL.skander);
    expect(await statusOf(portfolios.save({ ...draft, slug: 'dev' }))).toBe(409);
  });

  it('needs a candidate (403) with a profile (404)', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(portfolios.mine())).toBe(403);
    loginAsNew('CANDIDATE');
    expect(await statusOf(portfolios.mine())).toBe(404);
  });
});

describe('mock resume (BE-USER-08)', () => {
  it('writes a readable PDF: escaped text and offsets that point at the objects', async () => {
    const { id } = loginAs(EMAIL.candidate);
    const profile = db.profiles.find((p) => p.id === id)!;
    Object.assign(profile, { headline: undefined, lastName: 'Trabelsi (Ω)' });
    profile.education.push({ degree: 'Bac', institution: 'Lycée', year: 0 });
    const file = await portfolios.resume('moderne');
    expect(file.type).toBe('application/pdf');
    const pdf = String.fromCharCode(...new Uint8Array(await file.arrayBuffer()));
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('(Amira Trabelsi \\(?\\))');
    expect(pdf).toContain('Compétences : Java');
    expect(pdf).toContain('(- Bac, Lycée)');
    const offsets = [...pdf.matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
    expect(offsets.map((at) => pdf.slice(at, at + 7))).toEqual(['1 0 obj', '2 0 obj', '3 0 obj', '4 0 obj', '5 0 obj']);
  });
});
