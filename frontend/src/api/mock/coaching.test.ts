import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, jobByTitle, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { mockCoachingApi as coaching } from './coaching';
import { db } from './store';

const backend = () => jobByTitle('Développeur·se backend');
const OPTIONS = { type: 'MIXED', difficulty: 'STANDARD' } as const;
const amira = () => db.profiles.find((p) => p.firstName === 'Amira')!;

beforeEach(resetDb);

describe('mock interview practice (AI-INT-02)', () => {
  it('asks 5 questions covering every category', async () => {
    loginAs(EMAIL.candidate);
    const questions = await coaching.practice(backend().id, OPTIONS);
    expect(questions).toHaveLength(5);
    expect(new Set(questions.map((q) => q.category)).size).toBeGreaterThanOrEqual(3);
  });

  it('needs a candidate (403) with a CV (422)', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(coaching.practice(backend().id, OPTIONS))).toBe(403);
    loginAsNew('CANDIDATE');
    expect(await statusOf(coaching.practice(backend().id, OPTIONS))).toBe(422);
  });

  it('scores each answer on what it contains', async () => {
    loginAs(EMAIL.candidate);
    const question = 'Comment utilisez-vous Docker ?';
    const developed = `Par exemple, chez Medina Soft, j’ai mis en place Docker et réduit le déploiement de 40 minutes à 5. ${'Nous avons ensuite documenté chaque étape. '.repeat(6)}`;
    const { score, answers } = await coaching.feedback(backend().id, [
      { question, skills: ['Docker'], followUp: false, answer: ' ' },
      { question, skills: ['Docker'], followUp: false, answer: 'Je ne sais pas.' },
      { question, skills: ['Docker'], followUp: false, answer: 'Avec docker, simplement.' },
      { question, skills: ['Docker'], followUp: false, answer: developed },
      { question: 'Pourquoi cette entreprise ?', skills: [], followUp: false, answer: 'Votre entreprise me plaît.' },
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

describe('mock adaptive interview (AI-INT-04)', () => {
  type Answered = Parameters<typeof coaching.nextQuestion>[2];
  const options = (type: 'HR' | 'TECHNICAL' | 'MIXED', difficulty: 'EASY' | 'STANDARD' | 'HARD') => ({ type, difficulty });
  const reviewed = (answer: string, score: number, question = 'Racontez un projet avec Docker ?') => ({
    category: 'TECHNIQUE' as const, question, skills: ['Docker'], followUp: false, answer, score, strengths: [], improvements: [], seconds: null, presence: null,
  });
  const session = (...exchanges: ReturnType<typeof reviewed>[]) => ({ ...options('MIXED', 'HARD'), jobId: backend().id, mode: 'WRITTEN' as const, exchanges });

  it('keeps to the chosen type, follows up, then ends', async () => {
    loginAs(EMAIL.candidate);
    for (const [type, difficulty, max] of [['HR', 'EASY', 1], ['TECHNICAL', 'HARD', 5]] as const) {
      const done: Answered = [];
      for (let q = await coaching.nextQuestion(backend().id, options(type, difficulty), done); q; ) {
        done.push({ ...q, answer: 'J’ai travaillé avec Docker.' });
        q = await coaching.nextQuestion(backend().id, options(type, difficulty), done);
      }
      const followUps = done.filter((e) => e.followUp).length;
      expect(followUps).toBeGreaterThan(0);
      expect(followUps).toBeLessThanOrEqual(max);
      expect(new Set(done.map((e) => e.question)).size).toBe(done.length);
      expect(done.some((e) => e.category === 'TECHNIQUE')).toBe(type === 'TECHNICAL');
    }
  }, 20_000);

  it('saves a report only when asked, compares it with the last one, and keeps it private', async () => {
    loginAs(EMAIL.candidate);
    const weak = session(reviewed('J’ai utilisé Docker.', 40), reviewed('', 0));
    expect(await coaching.practiceReport(weak, false)).toMatchObject({ id: null, score: 20, previousScore: null, skillsToReview: ['Docker'] });
    expect(await coaching.savedReports()).toEqual([]);
    const first = await coaching.practiceReport(weak, true);
    const second = await coaching.practiceReport(session(reviewed('Chez Medina Soft, j’ai réduit le délai de 30 % avec Docker.', 75)), true);
    expect(second.previousScore).toBe(20);
    expect(second.criteria.find((c) => c.criterion === 'RESULT')).toEqual({ criterion: 'RESULT', met: 1, total: 1, previousMet: 0, previousTotal: 1 });
    expect(second.priorities).toEqual([{ criterion: 'DEVELOPMENT', exchange: 0, recurring: true }]);
    expect((await coaching.savedReports()).map((r) => r.id)).toEqual([second.id, first.id]);

    loginAs(EMAIL.skander);
    expect(await statusOf(coaching.savedReport(first.id!))).toBe(404);
    await coaching.deleteReport(first.id!);
    loginAs(EMAIL.candidate);
    expect(await coaching.savedReport(first.id!)).toEqual(first);
    await coaching.deleteReport(first.id!);
    expect(await statusOf(coaching.savedReport(first.id!))).toBe(404);
  });

  it('counts what a follow-up adds for its question', async () => {
    loginAs(EMAIL.candidate);
    const { criteria } = await coaching.practiceReport(
      session(reviewed('J’ai utilisé Docker.', 50), { ...reviewed('Un délai réduit de 30 %.', 50, 'Et le résultat ?'), followUp: true }), false,
    );
    expect(criteria.find((c) => c.criterion === 'RESULT')).toMatchObject({ met: 1, total: 1 });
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
