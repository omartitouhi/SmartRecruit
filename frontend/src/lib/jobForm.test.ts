import { describe, expect, it } from 'vitest';
import { makeJob } from '../test/fixtures';
import type { Job } from '../types';
import { composeDescription, EMPTY_JOB, hasDuration, jobSections, skillOf, toDraft, toFormState, toFormValues, validateJobForm, type JobFormState } from './jobForm';

const valid: JobFormState = {
  ...toFormState(EMPTY_JOB),
  title: 'Développeur Go',
  location: 'Tunis',
  missions: 'Vous construisez nos services.',
  requiredSkills: [skillOf('Go')],
};
const issues = (patch: Partial<JobFormState>, today = '2026-10-20') => validateJobForm({ ...valid, ...patch }, null, today);

describe('reading a saved offer', () => {
  it('gives an old offer the defaults of the fields it lacks', () => {
    const old = {
      id: 'old', companyId: 'c', title: 'Comptable', description: 'Tenir les comptes.', experienceLevel: 'JUNIOR', contractType: 'CDI', location: 'Sfax',
      requiredSkills: [{ name: 'Sage', mandatory: true, weight: 3 }],
    } as unknown as Job;
    expect(toDraft(old)).toEqual({
      ...EMPTY_JOB,
      title: 'Comptable', missions: 'Tenir les comptes.', experienceLevel: 'JUNIOR', location: 'Sfax',
      requiredSkills: [{ name: 'Sage', mandatory: true, weight: 3, minLevel: null }],
    });
  });

  it('survives the round trip through the form', () => {
    const values = toDraft(
      makeJob({
        contractType: 'CDD', durationMonths: 6, salaryMin: 2000, salaryMax: 3000, applicationDeadline: '2099-03-01', startDate: '2099-04-01',
        profile: 'Rigueur', offer: 'Mutuelle', minEducation: 'BAC_PLUS_3' as never, category: 'IT' as never, publishAt: '2099-01-10T09:00:00.000Z',
      }),
    );
    expect(toFormValues(toFormState(values))).toEqual(values);
  });

  it('drops the duration of a contract that has none', () => {
    expect(hasDuration('CDI')).toBe(false);
    expect(toFormValues({ ...valid, durationMonths: '6' }).durationMonths).toBeNull();
    expect(toFormValues({ ...valid, contractType: 'CDD', durationMonths: '6' }).durationMonths).toBe(6);
  });
});

describe('sections of the description (BE-JOB-17)', () => {
  it('keeps the filled sections, and reads an old description as the missions', () => {
    expect(jobSections({ description: ' Ancien texte ' })).toEqual([{ key: 'missions', title: 'Missions', text: 'Ancien texte' }]);
    expect(jobSections({ description: 'x', missions: 'Coder', profile: ' ', offer: 'Mutuelle' }).map((s) => s.title)).toEqual(['Missions', 'Ce que nous offrons']);
  });

  it('adds the titles only when there is more than the missions', () => {
    expect(composeDescription('Coder', ' ', null)).toBe('Coder');
    expect(composeDescription('Coder', 'Rigueur', 'Mutuelle')).toBe('Missions\nCoder\n\nProfil recherché\nRigueur\n\nCe que nous offrons\nMutuelle');
  });
});

describe('job form rules', () => {
  it('limits the whole description, not only the missions', () => {
    expect(issues({})).toEqual({});
    expect(issues({ profile: 'x'.repeat(19_990) }).missions).toBe('L’offre complète ne doit pas dépasser 20 000 caractères.');
  });

  it.each(['0', '61', '1.5', 'abc'])('refuses a duration of %s months, only for a fixed-term contract', (durationMonths) => {
    expect(issues({ contractType: 'CDD', durationMonths }).durationMonths).toBe('Entre 1 et 60 mois.');
    expect(issues({ contractType: 'CDI', durationMonths })).toEqual({});
  });

  it('checks the tags and the benefits', () => {
    expect(issues({ tags: ['x'.repeat(31)], benefits: Array.from({ length: 21 }, (_, i) => `b${i}`) })).toEqual({
      tags: '30 caractères au maximum chacun.',
      benefits: '20 au maximum.',
    });
  });

  it('wants a publication to come, before the deadline, but keeps an unchanged one', () => {
    expect(issues({ publishAt: '2020-01-01T09:00' }).publishAt).toBe('Choisissez une date et une heure à venir.');
    expect(validateJobForm({ ...valid, publishAt: '2020-01-01T09:00' }, null, '2026-10-20', '2020-01-01T09:00')).toEqual({});
    expect(issues({ publishAt: '2099-02-02T09:00', applicationDeadline: '2099-02-01' }).applicationDeadline).toBe('La clôture doit suivre la date de publication.');
    expect(issues({ publishAt: '2099-02-01T09:00', applicationDeadline: '2099-02-01' })).toEqual({});
  });
});
