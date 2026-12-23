import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, jobByTitle, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { mockCoachingApi as coaching } from './coaching';
import { db } from './store';

const backend = () => jobByTitle('Développeur·se backend');
const amira = () => db.profiles.find((p) => p.firstName === 'Amira')!;

beforeEach(resetDb);

describe('mock interview practice (AI-INT-02)', () => {
  it('asks 5 questions covering every category', async () => {
    loginAs(EMAIL.candidate);
    const questions = await coaching.practice(backend().id);
    expect(questions).toHaveLength(5);
    expect(new Set(questions.map((q) => q.category)).size).toBeGreaterThanOrEqual(3);
  });

  it('needs a candidate (403) with a CV (422)', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(coaching.practice(backend().id))).toBe(403);
    loginAsNew('CANDIDATE');
    expect(await statusOf(coaching.practice(backend().id))).toBe(422);
  });

  it('scores each answer on what it contains', async () => {
    loginAs(EMAIL.candidate);
    const question = 'Comment utilisez-vous Docker ?';
    const developed = `Par exemple, chez Medina Soft, j’ai mis en place Docker et réduit le déploiement de 40 minutes à 5. ${'Nous avons ensuite documenté chaque étape. '.repeat(6)}`;
    const { score, answers } = await coaching.feedback(backend().id, [
      { question, skills: ['Docker'], answer: ' ' },
      { question, skills: ['Docker'], answer: 'Je ne sais pas.' },
      { question, skills: ['Docker'], answer: 'Avec docker, simplement.' },
      { question, skills: ['Docker'], answer: developed },
      { question: 'Pourquoi cette entreprise ?', skills: [], answer: 'Votre entreprise me plaît.' },
    ]);
    expect(answers.map((a) => a.score)).toEqual([0, 10, 25, 100, 0]);
    expect(answers[2].strengths).toEqual(['Vous parlez de Docker.']);
    expect(answers[3].improvements).toEqual([]);
    expect(score).toBe(27);
  });

  it('refuses an empty list instead of a meaningless score', async () => {
    loginAs(EMAIL.candidate);
    expect(await statusOf(coaching.feedback(backend().id, []))).toBe(422);
  });
});

describe('mock learning plan (AI-REC-03)', () => {
  it('sorts the missing skills: mandatory and heavy first, desired last', async () => {
    const { id } = loginAs(EMAIL.candidate);
    const job = backend();
    job.requiredSkills = [
      { name: 'Cobol', mandatory: false, weight: 5, minLevel: null },
      { name: 'Rust', mandatory: true, weight: 3, minLevel: null },
      { name: 'Go', mandatory: true, weight: 4, minLevel: null },
      { name: 'Java', mandatory: true, weight: 5, minLevel: null },
    ];
    const plan = await coaching.plan(id, job.id);
    expect(plan.map((g) => `${g.skill} ${g.priority}`)).toEqual(['Go HIGH', 'Rust MEDIUM', 'Cobol LOW']);
    expect(plan[0].steps[0]).toContain('Go');
    expect(plan[2].reason).not.toBe(plan[0].reason);
  });

  it('is personal (403)', async () => {
    const { id } = loginAs(EMAIL.candidate);
    loginAs(EMAIL.skander);
    expect(await statusOf(coaching.plan(id, backend().id))).toBe(403);
  });
});

describe('mock assistant (AI-CHAT-01)', () => {
  it.each([
    ['Quel est le salaire ?', /3.200/],
    ['Y a-t-il du télétravail ?', /Hybride/i],
    ['Est-ce un CDI ?', /CDI/],
    ['Dans quelle ville ?', /Tunis/],
    ['Que me manque-t-il ?', /GraphQL/],
    ['Quelles technologies ?', /Spring Boot/],
    ['Quel niveau faut-il ?', /Senior/i],
    ['Quelle est la mission ?', /conteneurs/],
    ['Que dit mon profil ?', /Java/],
  ])('answers "%s" from the offer or the profile', async (question, reply) => {
    loginAs(EMAIL.candidate);
    const answer = await coaching.chat(question, backend().id);
    expect(answer.answered).toBe(true);
    expect(answer.reply).toMatch(reply);
  });

  it('says so when it does not know, or without an offer', async () => {
    loginAs(EMAIL.candidate);
    Object.assign(backend(), { salaryMin: null, salaryMax: null, workMode: undefined });
    expect((await coaching.chat('Quel salaire ?', backend().id)).answered).toBe(false);
    expect((await coaching.chat('Bonjour', backend().id)).answered).toBe(false);
    expect((await coaching.chat('Quel salaire ?')).reply).toMatch(/Ouvrez une offre/);
    expect((await coaching.chat('Télétravail ?', backend().id)).reply).toMatch(/Mode de travail/);
  });

  it('adapts to a complete, empty or missing profile', async () => {
    loginAs(EMAIL.candidate);
    backend().requiredSkills = backend().requiredSkills.filter((s) => s.name === 'Java');
    expect((await coaching.chat('Que me manque-t-il ?', backend().id)).reply).toMatch(/couvre toutes/);
    amira().skills = [];
    expect((await coaching.chat('Mon profil ?')).reply).toMatch(/aucune compétence/);
    loginAsNew('CANDIDATE');
    expect((await coaching.chat('Mon profil ?')).answered).toBe(false);
    expect((await coaching.chat('Que me manque-t-il ?', backend().id)).answered).toBe(true);
  });
});
