import { describe, expect, it } from 'vitest';
import { makeProfile } from '../test/fixtures';
import type { CandidateLanguage, Education } from '../types';
import { degreeYears, prerequisites } from './prerequisites';

const degree = (name: string): Education => ({ degree: name, institution: 'X', year: 2020 });
const profile = (languages: CandidateLanguage[], education: Education[] = []) => makeProfile({ languages, education });
const statuses = (...args: Parameters<typeof prerequisites>) => prerequisites(...args).map((p) => p.status);

describe('prerequisites (FE-JOB-20)', () => {
  it('has nothing to show for an offer without prerequisites', () => {
    expect(prerequisites({}, makeProfile())).toEqual([]);
    expect(prerequisites({ requiredLanguages: [], minEducation: null }, null)).toEqual([]);
  });

  it('treats the French and English names of a language as the same one', () => {
    const job = { requiredLanguages: [{ language: 'Anglais', minLevel: 'B2' as const }] };
    expect(statuses(job, profile([{ language: 'English', level: 'C1' }]))).toEqual(['MET']);
  });

  it('compares each language with the minimum, whatever the case and accents', () => {
    const job = {
      requiredLanguages: [
        { language: 'français', minLevel: 'B2' as const },
        { language: 'Anglais', minLevel: 'C1' as const },
        { language: 'Arabe', minLevel: 'C2' as const },
        { language: 'Allemand', minLevel: 'A1' as const },
        { language: 'Italien', minLevel: 'A2' as const },
      ],
    };
    const candidate = profile([
      { language: 'Francais', level: 'B2' },
      { language: 'Anglais', level: 'B2' },
      { language: 'Arabe', level: 'NATIVE' },
      { language: 'Italien', level: null },
    ]);
    expect(statuses(job, candidate)).toEqual(['MET', 'NOT_MET', 'MET', 'NOT_MET', 'UNKNOWN']);
    expect(prerequisites(job, candidate)[1]).toMatchObject({ label: 'Anglais · C1 minimum', own: 'B2' });
  });

  it('is « à confirmer » when the profile says nothing', () => {
    const job = { requiredLanguages: [{ language: 'Anglais', minLevel: 'B2' as const }], minEducation: 'BAC_3' as const };
    expect(statuses(job, null)).toEqual(['UNKNOWN', 'UNKNOWN']);
    expect(statuses(job, profile([], []))).toEqual(['UNKNOWN', 'UNKNOWN']);
  });

  it('compares the best degree with the minimum education', () => {
    const job = { minEducation: 'BAC_5' as const };
    expect(statuses(job, profile([], [degree('Licence en informatique'), degree('Diplôme d’ingénieur')]))).toEqual(['MET']);
    expect(statuses(job, profile([], [degree('Licence en informatique')]))).toEqual(['NOT_MET']);
    // An unknown degree may be enough: the candidate is not told « non atteint ».
    expect(statuses(job, profile([], [degree('Licence'), degree('Certificat maison')]))).toEqual(['UNKNOWN']);
  });

  it.each([
    ['Doctorat en physique', 8],
    ['Mastère spécialisé', 5],
    ['Bac + 4 commerce', 4],
    ['Maîtrise de droit', 3],
    ['BTS comptabilité', 2],
    ['Baccalauréat scientifique', 0],
    ['Certificat maison', null],
  ])('reads « %s » as bac+%s', (name, years) => {
    expect(degreeYears(name)).toBe(years);
  });
});
