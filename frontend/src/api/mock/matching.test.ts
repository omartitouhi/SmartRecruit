import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { makeJob, makeProfile } from '../../test/fixtures';
import { EMPTY_PREFERENCES } from '../../lib/preferences';
import type { CandidatePreferences, CandidateSkill, JobLanguage, JobSkill } from '../../types';
import { EMPTY } from '../../pages/candidate/profile/form';
import { mockCandidatesApi as candidates } from './candidates';
import { mockJobsApi as jobs } from './jobs';
import { judgeOffer } from './preferences';
import { computeMatch, MANDATORY_CAP, missingMandatorySkills } from './scoring';
import { db } from './store';

beforeEach(resetDb);

const skill = (name: string, level: CandidateSkill['level'] = null): CandidateSkill => ({ name, level, years: null });
const spec = (name: string, extra: Partial<JobSkill> = {}): JobSkill => ({ name, mandatory: true, weight: 3, minLevel: null, ...extra });
const profileWith = (skills: CandidateSkill[]) =>
  makeProfile({
    skills,
    experiences: [{ title: 'Dev', company: 'X', startDate: '2018-01', endDate: '2025-01', description: '' }],
    education: [{ degree: 'Master Génie Logiciel', institution: 'ESPRIT', year: 2018 }],
  });
const skillsPoints = (profile: ReturnType<typeof profileWith>, required: JobSkill[]) =>
  computeMatch(profile, makeJob({ requiredSkills: required })).criteria[0].contribution;

describe('mock weighted matching (AI-MATCH-05)', () => {
  it('equal weights without levels give the plain coverage, as before', () => {
    const profile = profileWith([skill('Java'), skill('Docker')]);
    const required = ['Java', 'Docker', 'Kafka', 'Go'].map((n) => spec(n, { mandatory: false }));
    expect(skillsPoints(profile, required)).toBe(25); // 2 sur 4 → 50 % de 50 points
    expect(computeMatch(profile, makeJob({ requiredSkills: required })).cappedAt).toBeUndefined();
  });

  it('weighs each skill and compares the level with the minimum', () => {
    const profile = profileWith([skill('Java', 'BEGINNER'), skill('Docker', 'EXPERT')]);
    expect(skillsPoints(profile, [spec('Java', { weight: 5, minLevel: 4 }), spec('Docker', { weight: 5 })])).toBe(37.5);
    // A level « à confirmer » is not compared with the minimum.
    expect(skillsPoints(profileWith([skill('Java')]), [spec('Java', { minLevel: 5 })])).toBe(50);
    const text = computeMatch(profile, makeJob({ requiredSkills: [spec('Java', { minLevel: 4 })] })).criteria[0].explanation;
    expect(text).toContain('Niveau inférieur au minimum : Java (débutant, attendu avancé).');
  });

  it('caps the score and names the missing mandatory skill', () => {
    const profile = profileWith([skill('Java', 'EXPERT')]);
    const job = makeJob({ requiredSkills: [spec('Java', { weight: 5 }), spec('Kubernetes', { weight: 1 }), spec('Go', { mandatory: false })] });
    const match = computeMatch(profile, job);
    expect(match.score).toBe(MANDATORY_CAP);
    expect(match.uncappedScore).toBeGreaterThan(MANDATORY_CAP);
    expect(match.missingMandatorySkills).toEqual(['Kubernetes']);
    expect(match.criteria[0].explanation).toContain('Obligatoire manquante : Kubernetes.');
    expect(match.criteria[0].explanation).toContain('Souhaitée manquante : Go.');
    expect(missingMandatorySkills(profile, job)).toEqual(['Kubernetes']);
  });
});

describe('mock languages criterion (AI-MATCH-06)', () => {
  const candidate = {
    ...profileWith([skill('Java')]),
    languages: [{ language: 'Anglais', level: 'B1' as const }, { language: 'Français', level: null }],
  };
  const match = (requiredLanguages: JobLanguage[]) => computeMatch(candidate, makeJob({ requiredSkills: [spec('Java')], requiredLanguages }));

  it('keeps three criteria at 50/30/20 without a required language', () => {
    const plain = computeMatch(candidate, makeJob({ requiredSkills: [spec('Java')] }));
    expect(plain.criteria.map((c) => c.weight)).toEqual([0.5, 0.3, 0.2]);
    // Computed a few milliseconds apart.
    expect({ ...match([]), computedAt: plain.computedAt }).toEqual(plain);
  });

  it('adds « Langues » with weights 45/25/15/15', () => {
    const scored = match([{ language: 'anglais', minLevel: 'B1' }]);
    expect(scored.criteria.map((c) => [c.label, c.weight])).toEqual([
      ['Compétences techniques', 0.45],
      ['Expérience', 0.25],
      ['Formation', 0.15],
      ['Langues', 0.15],
    ]);
    expect(scored.criteria[3].contribution).toBe(15);
  });

  it('spreads the weights when the candidate has no known language', () => {
    const job = makeJob({ requiredSkills: [spec('Java')], requiredLanguages: [{ language: 'Anglais', minLevel: 'B1' }] });
    const { criteria, score } = computeMatch({ ...candidate, languages: [] }, job);
    expect(criteria[3]).toMatchObject({ label: 'Langues', weight: 0, contribution: 0 });
    expect(criteria[3].explanation).toMatch(/^Données insuffisantes/);
    expect(criteria.reduce((sum, c) => sum + c.weight, 0)).toBeCloseTo(1, 3);
    expect(criteria[0].contribution).toBe(52.9);
    expect(score).toBeLessThanOrEqual(100);
  });

  it('compares the best degree with the minimum education, pro rata below', () => {
    const education = (degree: string, minEducation: 'BAC_3' | 'BAC_8') =>
      computeMatch({ ...candidate, education: [{ degree, institution: 'X', year: 2020 }] }, makeJob({ requiredSkills: [spec('Java')], minEducation }))
        .criteria[2];
    expect(education('Master', 'BAC_3').contribution).toBe(20);
    expect(education('Master', 'BAC_8').contribution).toBe(12.5);
    expect(education('Certificat maison', 'BAC_3')).toMatchObject({ weight: 0, contribution: 0 });
  });

  it('gives part of the points below the minimum, all of them for an unknown level, none for a missing language', () => {
    const points = (language: string, minLevel: JobLanguage['minLevel']) => match([{ language, minLevel }]).criteria[3].contribution;
    expect(points('Anglais', 'C2')).toBe(7.5); // B1 is the 3rd step of 6
    expect(points('Français', 'C1')).toBe(15);
    expect(points('Allemand', 'A1')).toBe(0);
    expect(match([{ language: 'Allemand', minLevel: 'A1' }]).criteria[3].explanation).toBe('Allemand : absente du profil (demandé : A1).');
  });
});

describe('mock preference-aware recommendations (AI-REC-05)', () => {
  const prefs = (p: Partial<CandidatePreferences>): CandidatePreferences => ({ ...EMPTY_PREFERENCES, ...p });

  it('leaves everything unchanged without preferences', () => {
    expect(judgeOffer(undefined, makeJob())).toBeNull();
    expect(judgeOffer(prefs({ targetTitles: ['Dev'] }), makeJob())).toBeNull();
  });

  it('excludes contract, work mode and city mismatches', () => {
    expect(judgeOffer(prefs({ contractTypes: ['FREELANCE'] }), makeJob())?.excluded).toBe(true);
    expect(judgeOffer(prefs({ remote: ['REMOTE'] }), makeJob())?.excluded).toBe(true);
    expect(judgeOffer(prefs({ locations: ['Sfax'] }), makeJob())?.excluded).toBe(true);
    expect(judgeOffer(prefs({ locations: ['Sfax'] }), makeJob({ workMode: 'REMOTE' }))?.excluded).toBe(false);
    const moving = judgeOffer(prefs({ locations: ['Sfax'], willingToRelocate: true }), makeJob());
    expect(moving).toEqual({ excluded: false, factor: 0.85, notes: ['Poste à Tunis, hors de vos villes (mobilité acceptée)'] });
  });

  it('penalises a salary below 80 % of the expectation and says so', () => {
    const low = judgeOffer(prefs({ expectedSalary: 4000 }), makeJob({ salaryMin: 2000, salaryMax: 3000 }));
    expect(low).toEqual({
      excluded: false,
      factor: 0.6,
      notes: ['Salaire proposé (jusqu\'à 3 000 TND) inférieur de plus de 20 % à vos attentes (4 000 TND)'],
    });
    const fair = judgeOffer(prefs({ expectedSalary: 4000, contractTypes: ['CDI'] }), makeJob({ salaryMax: 3200 }));
    expect(fair?.notes).toEqual(['Correspond à vos critères : CDI, salaire attendu']);
  });

  it('applies the preferences to the recommendations of a seeded candidate', async () => {
    loginAs(EMAIL.candidate);
    const before = await jobs.recommendations(50);
    const amira = db.profiles.find((p) => p.firstName === 'Amira')!;
    amira.preferences = prefs({ contractTypes: ['STAGE'] });
    const after = await jobs.recommendations(50);
    const internships = db.jobs.filter((j) => j.status === 'PUBLISHED' && j.contractType === 'STAGE').map((j) => j.id);
    expect(after.every((r) => internships.includes(r.jobId))).toBe(true);
    expect(after.length).toBeLessThan(before.length);
  });
});

describe('mock profile skills and languages (BE-USER-10, BE-USER-11)', () => {
  const request = {
    ...EMPTY,
    firstName: 'Sana',
    lastName: 'Ayari',
    email: 'sana@demo.tn',
    phone: null,
    location: null,
    experiences: [],
    education: [],
  };

  it('keeps the levels, accepts plain strings and drops duplicates', async () => {
    loginAsNew('CANDIDATE');
    const saved = await candidates.saveMyProfile({
      ...request,
      skills: [{ name: 'Java', level: 'EXPERT', years: 6 }, 'Docker' as unknown as CandidateSkill, skill('java', 'BEGINNER')],
      languages: [{ language: 'Anglais', level: 'B2' }],
    });
    expect(saved.skills).toEqual([{ name: 'Java', level: 'EXPERT', years: 6 }, skill('Docker')]);
    expect(saved.languages).toEqual([{ language: 'Anglais', level: 'B2' }]);
  });

  it('rejects an unknown CEFR level with 400', async () => {
    loginAsNew('CANDIDATE');
    const unknown = { language: 'Anglais', level: 'B3' } as unknown as { language: string; level: null };
    expect(await statusOf(candidates.saveMyProfile({ ...request, skills: [], languages: [unknown] }))).toBe(400);
  });
});
