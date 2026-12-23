import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, jobByTitle, loginAs, resetDb, statusOf } from '../../test/mockDb';
import type { RatedJob } from '../jobAssistant';
import { mockJobAssistantApi as assistant } from './jobAssistant';
import { db } from './store';

beforeEach(() => {
  resetDb();
  loginAs(EMAIL.recruiter);
});

describe('mock offer draft (AI-JOB-02)', () => {
  const request = { title: ' Dev Go ', skills: ['Go', 'SQL', 'Git', 'Docker'], experienceLevel: 'SENIOR' as const, contractType: 'CDI' as const };

  it('writes the missions around the first skills and the profile around all of them', async () => {
    const draft = await assistant.draft({ ...request, location: ' Tunis ' });
    expect(draft.missions).toContain('poste de Dev Go à Tunis, en CDI');
    expect(draft.missions).not.toContain('Docker');
    expect(draft.profile).toContain('- Pratique de Docker');
    expect(draft.profile).toContain('Expérience confirmée');
    const junior = await assistant.draft({ ...request, experienceLevel: 'JUNIOR' });
    expect(junior.missions).toContain('poste de Dev Go, en CDI');
    expect(junior.profile).toContain('Première expérience');
  });

  it('is reserved to recruiters (403)', async () => {
    loginAs(EMAIL.candidate);
    expect(await statusOf(assistant.draft(request))).toBe(403);
    expect(await statusOf(assistant.bias('jeune diplômé'))).toBe(403);
  });
});

describe('mock biased wordings (AI-JOB-03)', () => {
  it('locates each wording in the text, in reading order and without overlap', async () => {
    const text = 'Une équipe jeune et dynamique cherche un jeune diplômé, célibataire, de langue maternelle anglaise et de bonne présentation.';
    const found = await assistant.bias(text);
    expect(found.map((f) => [f.category, f.excerpt])).toEqual([
      ['AGE', 'équipe jeune et dynamique'],
      ['AGE', 'jeune diplômé'],
      ['FAMILY', 'célibataire'],
      ['ORIGIN', 'langue maternelle'],
      ['APPEARANCE', 'bonne présentation'],
    ]);
    for (const f of found) expect(text.slice(f.start, f.end)).toBe(f.excerpt);
  });

  it('counts overlapping rules once and leaves a neutral text alone', async () => {
    expect(await assistant.bias('Des candidats jeunes et dynamiques')).toHaveLength(1);
    expect(await assistant.bias('Une équipe collaborative, débutants acceptés')).toEqual([]);
  });
});

describe('mock attractiveness (AI-JOB-04)', () => {
  const complete: RatedJob = {
    title: 'Développeur Go',
    description: '',
    missions: 'mot '.repeat(100),
    profile: 'Curieux',
    offer: 'Mutuelle',
    requiredSkills: [{ name: 'Go', mandatory: true, weight: 3, minLevel: null }],
    salaryMin: 3000,
    salaryMax: null,
    workMode: 'REMOTE',
    recruitmentSteps: [{ name: 'Appel', duration: null, stage: 'IN_REVIEW' }],
  };

  it('gives 100 to a complete offer', async () => {
    expect(await assistant.attractiveness(complete)).toEqual({ score: 100, suggestions: [] });
    expect((await assistant.attractiveness({ ...complete, offer: null, benefits: ['Mutuelle'] })).score).toBe(100);
  });

  it('lists what would earn the most points first', async () => {
    const { score, suggestions } = await assistant.attractiveness({
      ...complete,
      title: 'DEV',
      missions: '',
      description: 'Court',
      profile: null,
      offer: ' ',
      requiredSkills: [],
      salaryMin: null,
      recruitmentSteps: [],
    });
    expect(score).toBe(5);
    expect(suggestions.map((s) => s.gain)).toEqual([20, 20, 15, 15, 10, 10, 5]);
    expect(suggestions.find((s) => s.field === 'requiredSkills')?.message).toMatch(/Ajoutez/);
  });

  it('warns about too many skills and a text too long', async () => {
    const requiredSkills = Array.from({ length: 11 }, (_, i) => ({ name: `s${i}`, mandatory: i === 0, weight: 3, minLevel: null }));
    const { suggestions } = await assistant.attractiveness({ ...complete, requiredSkills, missions: 'mot '.repeat(601) });
    expect(suggestions.map((s) => s.message)).toEqual([expect.stringMatching(/découragent/), expect.stringMatching(/Raccourcissez/)]);
  });
});

describe('mock salary estimate (AI-JOB-05)', () => {
  const offers = (count: number, location: string) => {
    const model = jobByTitle('Développeur·se backend');
    for (let i = 0; i < count; i++) {
      db.jobs.push({ ...model, id: `${location}${i}`, location, salaryMin: 1000 * (i + 1), salaryMax: i % 2 ? null : 1000 * (i + 1) });
    }
  };

  it('gives no amount under 5 comparable offers, to any signed-in user', async () => {
    loginAs(EMAIL.candidate);
    expect(await assistant.estimateSalary({ skills: ['java'], experienceLevel: 'SENIOR' })).toEqual({
      sufficient: false,
      offersUsed: 1,
      low: null,
      median: null,
      high: null,
      sameCity: false,
    });
  });

  it('keeps to the city when it has enough offers, else uses every city', async () => {
    db.jobs = db.jobs.slice(0, 1);
    offers(5, 'Bizerte');
    db.jobs[0].salaryMin = db.jobs[0].salaryMax = null;
    const request = { skills: ['JAVA'], experienceLevel: 'SENIOR' as const };
    expect(await assistant.estimateSalary({ ...request, city: ' bizerte ' })).toEqual({ sufficient: true, offersUsed: 5, low: 2000, median: 3000, high: 4000, sameCity: true });
    expect(await assistant.estimateSalary({ ...request, city: 'Sfax' })).toMatchObject({ sufficient: true, sameCity: false });
    Object.assign(db.jobs[1], { salaryMin: null, salaryMax: 1000 });
    expect((await assistant.estimateSalary(request)).low).toBe(2000);
  });
});
