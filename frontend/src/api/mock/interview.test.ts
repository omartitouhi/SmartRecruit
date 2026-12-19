import { beforeEach, describe, expect, it } from 'vitest';
import { isEvaluable } from '../../lib/evaluation';
import { questionsAsText } from '../../lib/interviewPrep';
import { EMAIL, jobByTitle, loginAs, resetDb, statusOf } from '../../test/mockDb';
import type { EvaluationRequest } from '../../types';
import { mockApplicationsApi as applications } from './applications';
import { generateInterviewQuestions } from './interviewQuestions';
import { db } from './store';

const backend = () => jobByTitle('Développeur·se backend');
const skander = () => db.profiles.find((p) => p.email === EMAIL.skander)!;
const interviewApplication = () => db.applications.find((a) => a.candidateId === skander().id && a.jobId === backend().id)!;

const grid = (n: number, recommendation: EvaluationRequest['recommendation'] = 'FAVORABLE'): EvaluationRequest => ({
  scores: { TECHNICAL_SKILLS: n, COMMUNICATION: n, MOTIVATION: n, CULTURE_FIT: n },
  opinion: `Avis ${n}`,
  recommendation,
});

beforeEach(resetDb);

describe('mock interview questions (AI-INT-01)', () => {
  it('gives 8 to 10 questions sorted by category, one per missing skill', () => {
    const job = { ...backend(), requiredSkills: [...backend().requiredSkills, { name: 'Rust', mandatory: true, weight: 3, minLevel: null }] };

    const { questions, missingSkills } = generateInterviewQuestions(skander(), job);

    expect(missingSkills).toContain('Rust');
    expect(questions.length).toBeGreaterThanOrEqual(8);
    expect(questions.length).toBeLessThanOrEqual(10);
    const order = ['TECHNIQUE', 'EXPERIENCE', 'COMPETENCES_MANQUANTES', 'COMPORTEMENTAL'];
    expect(questions.map((q) => order.indexOf(q.category))).toEqual([...questions.map((q) => order.indexOf(q.category))].sort());
    for (const skill of missingSkills) {
      expect(questions.some((q) => q.category === 'COMPETENCES_MANQUANTES' && q.skills.includes(skill))).toBe(true);
    }
    expect(questions.find((q) => q.category === 'EXPERIENCE')!.question).toContain('Cap Bon Logistics');
  });

  it('groups missing skills beyond 6 and still stays within 10 questions', () => {
    const extra = ['Rust', 'Go', 'Scala', 'Elixir', 'Haskell', 'OCaml', 'Erlang', 'Zig'].map((name) => ({ name, mandatory: true, weight: 3, minLevel: null }));
    const { questions } = generateInterviewQuestions(skander(), { ...backend(), requiredSkills: [...backend().requiredSkills, ...extra] });
    expect(questions).toHaveLength(10);
    expect(questions.filter((q) => q.category === 'COMPETENCES_MANQUANTES')).toHaveLength(6);
  });

  it('is for recruiters only and answers 422 without an analysed CV', async () => {
    loginAs(EMAIL.recruiter);
    const result = await applications.interviewQuestions(skander().id, backend().id);
    expect(result.questions.length).toBeGreaterThanOrEqual(8);
    expect(questionsAsText(result.questions, 'Titre')).toMatch(/^Titre\n\nTechnique\n1\. /);

    skander().cvAnalysisStatus = 'NONE';
    expect(await statusOf(applications.interviewQuestions(skander().id, backend().id))).toBe(422);
    loginAs(EMAIL.candidate);
    expect(await statusOf(applications.interviewQuestions(skander().id, backend().id))).toBe(403);
  });
});

describe('mock interview evaluations (BE-INT-03)', () => {
  it('starts from the seeded evaluation, upserts one per recruiter and averages them', async () => {
    const me = loginAs(EMAIL.recruiter);
    const id = interviewApplication().id;
    const seeded = await applications.evaluations(id);
    expect(seeded.count).toBe(1);

    const saved = await applications.saveEvaluation(id, grid(2, 'RESERVE'));
    expect(saved.authorId).toBe(me.id);
    const again = await applications.saveEvaluation(id, grid(3, 'RESERVE'));
    expect(again.id).toBe(saved.id);

    const summary = await applications.evaluations(id);
    expect(summary.count).toBe(1);
    expect(summary.evaluations[0].scores.TECHNICAL_SKILLS).toBe(3);
    expect(summary.overallAverage).toBe(3);
    expect(summary.recommendations).toEqual({ FAVORABLE: 0, RESERVE: 1, DEFAVORABLE: 0 });
    expect(summary.criteria.map((c) => c.label)).toEqual(['Compétences techniques', 'Communication', 'Motivation', 'Adéquation culturelle']);
  });

  it('validates the grid and refuses an interview that is not confirmed', async () => {
    loginAs(EMAIL.recruiter);
    const id = interviewApplication().id;
    expect(await statusOf(applications.saveEvaluation(id, { ...grid(3), scores: { ...grid(3).scores, MOTIVATION: 6 } }))).toBe(400);
    expect(await statusOf(applications.saveEvaluation(id, { ...grid(3), opinion: '  ' }))).toBe(400);
    interviewApplication().interview = { ...interviewApplication().interview!, status: 'PROPOSED', scheduledAt: null };
    expect(await statusOf(applications.saveEvaluation(id, grid(3)))).toBe(409);
  });

  it('keeps evaluations away from candidates and other companies', async () => {
    const id = interviewApplication().id;
    loginAs(EMAIL.skander);
    expect(await statusOf(applications.evaluations(id))).toBe(403);
    expect(await statusOf(applications.saveEvaluation(id, grid(4)))).toBe(403);
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(applications.evaluations(id))).toBe(403);
    expect(await statusOf(applications.saveEvaluation(id, grid(4)))).toBe(403);
  });

  it('opens the grid once the interview is confirmed or passed, never when cancelled', () => {
    const base = { durationMinutes: 60, mode: 'VIDEO' as const, location: null };
    expect(isEvaluable(null)).toBe(false);
    expect(isEvaluable({ ...base, scheduledAt: '2099-01-01T09:00:00Z', status: 'CONFIRMED' })).toBe(true);
    expect(isEvaluable({ ...base, scheduledAt: '2099-01-01T09:00:00Z' })).toBe(true);
    expect(isEvaluable({ ...base, scheduledAt: null, status: 'PROPOSED' })).toBe(false);
    expect(isEvaluable({ ...base, scheduledAt: '2020-01-01T09:00:00Z', status: 'PROPOSED' })).toBe(true);
    expect(isEvaluable({ ...base, scheduledAt: '2020-01-01T09:00:00Z', status: 'CANCELLED' })).toBe(false);
  });
});
