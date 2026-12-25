import { describe, expect, it } from 'vitest';
import { makeJob } from '../test/fixtures';
import { documentError, draftFromJob, dueLabel, fillLetter, termsDraft, termsErrors, toTerms } from './offers';

const draft = { ...draftFromJob(makeJob({ salaryMin: 3200 })), startDate: '2027-02-01', answerBy: '2027-01-15' };

describe('offer letters (FE-OFFER-01)', () => {
  it('starts from the job, and round-trips the terms', () => {
    expect(draft).toMatchObject({ jobTitle: 'Développeur backend', salary: '3200', contractType: 'CDI', location: 'Tunis' });
    expect(draftFromJob(makeJob()).salary).toBe('');
    const terms = toTerms({ ...draft, trialMonths: '6', benefits: ' Mutuelle ', endDate: '2027-08-01' });
    expect(terms).toMatchObject({ salary: 3200, trialMonths: 6, benefits: 'Mutuelle', endDate: '2027-08-01' });
    expect(toTerms(termsDraft(terms))).toEqual(terms);
    expect(toTerms(termsDraft(toTerms(draft)))).toMatchObject({ trialMonths: null, benefits: null, endDate: null });
  });

  it('says what is missing or impossible', () => {
    expect(termsErrors(draft, '2027-01-01')).toEqual({});
    expect(Object.keys(termsErrors({ ...draft, jobTitle: ' ', location: '', salary: '12,5', startDate: '', answerBy: '', trialMonths: '13' }, '2027-01-01')).sort()).toEqual([
      'answerBy', 'jobTitle', 'location', 'salary', 'startDate', 'trialMonths',
    ]);
    expect(termsErrors({ ...draft, contractType: 'CDD' }, '2027-01-01').endDate).toBeDefined();
    expect(termsErrors({ ...draft, endDate: '2027-01-31' }, '2027-01-01').endDate).toBeDefined();
    expect(termsErrors(draft, '2027-01-16').answerBy).toBe('Cette date est passée.');
    expect(termsErrors({ ...draft, answerBy: '2027-02-02' }, '2027-01-01').answerBy).toContain('avant le premier jour');
  });

  it('fills the letter like the server, and lists the fields it cannot fill', () => {
    const names = { candidate: 'Amira', company: 'Fret' };
    const { text, missing } = fillLetter('{candidat} {salaire} {debut} {contrat} {essai} {prime} {essai}', draft, names);
    expect(text.replace(/\s/g, ' ')).toBe('Amira 3 200 TND brut par mois 1er février 2027 contrat à durée indéterminée (CDI) {essai} {prime} {essai}');
    expect(missing).toEqual(['{essai}', '{prime}']);
  });

  it('checks a document and names a due date', () => {
    expect(documentError(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).toBeNull();
    expect(documentError(new File(['x'], 'a.docx', { type: 'application/msword' }))).toContain('PDF');
    expect(documentError(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'a.png', { type: 'image/png' }))).toContain('5 Mo');
    expect([-7, -1, 0, 3].map(dueLabel)).toEqual(['7 jours avant le premier jour', '1 jour avant le premier jour', 'Le premier jour', '3 jours après le premier jour']);
  });
});
