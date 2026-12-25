import { describe, expect, it } from 'vitest';
import { isPrivateTopic, questionErrors, summaryTag } from './firstInterview';

describe('first interview (FE-AIINT)', () => {
  it('warns about private life, not about the job', () => {
    for (const text of ['Avez-vous des enfants ?', 'Êtes-vous mariée ?', 'Quel est votre âge ?', 'Votre santé vous permet-elle de voyager ?']) {
      expect(isPrivateTopic(text), text).toBe(true);
    }
    for (const text of ['Racontez un désaccord dans une équipe.', 'Quels langages utilisez-vous ?', 'D’où vient votre motivation ?']) {
      expect(isPrivateTopic(text), text).toBe(false);
    }
  });

  it('asks for one named criterion per question', () => {
    expect(questionErrors([{ criterion: 'Java', text: 'Un projet ?' }, { criterion: ' java ', text: ' ' }, { criterion: '', text: 'Et ?' }])).toEqual([
      { criterion: undefined, text: undefined },
      { criterion: 'Ce critère est déjà utilisé : choisissez-en un autre.', text: 'Écrivez la question.' },
      { criterion: 'Nommez le critère.', text: undefined },
    ]);
  });

  it('tells the team where the interview is', () => {
    const base = { applicationId: 'a', status: 'INVITED' as const, mode: null, expired: false, expiresAt: '', completedAt: null, reviewed: false };
    expect(summaryTag(base).label).toBe('Invité au premier entretien');
    expect(summaryTag({ ...base, status: 'IN_PROGRESS' }).label).toBe('Premier entretien en cours');
    expect(summaryTag({ ...base, expired: true }).label).toBe('Premier entretien expiré');
    expect(summaryTag({ ...base, status: 'COMPLETED', mode: 'WITHOUT_AI' }).label).toBe('Premier entretien à lire (sans IA)');
    expect(summaryTag({ ...base, status: 'COMPLETED', reviewed: true }).label).toBe('Premier entretien lu');
    expect(summaryTag({ ...base, status: 'ERASED' }).label).toBe('Premier entretien effacé');
  });
});
