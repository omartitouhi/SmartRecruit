import { HttpError } from '../../lib/errors';
import type { MyTest, SkillBadge, TechnicalTest, TestState } from '../../types';
import type { AlertsApi, BadgesApi, TemplatesApi, TestsApi } from '../jobExtras';
import { applyRule } from './applications';
import { scheduledOfferChanged } from './jobs';
import { assertOwnsJob, clone, currentAccount, db, delay, findJob, now, recruiterCompany, requireRole, save, uuid } from './store';
import type { MockTest, MockAttempt } from './seed';

const MAX_ALERTS = 5;
const MAX_TEMPLATES = 50;

export const mockAlertsApi: AlertsApi = {
  async list() {
    await delay();
    const { id } = requireRole('CANDIDATE');
    return db.alerts.filter((a) => a.candidateId === id).map(({ candidateId: _candidate, ...alert }) => clone(alert));
  },
  async create(request) {
    await delay();
    const { id } = requireRole('CANDIDATE');
    const alert = {
      id: uuid(),
      name: request.name?.trim() || null,
      keyword: request.keyword?.trim() || null,
      location: request.location?.trim() || null,
      skills: request.skills ?? [],
      contractType: request.contractType ?? null,
      experienceLevel: request.experienceLevel ?? null,
      createdAt: now(),
    };
    if (!alert.keyword && !alert.location && !alert.skills.length && !alert.contractType && !alert.experienceLevel) {
      throw new HttpError(400, 'Choisissez au moins un critère');
    }
    if (db.alerts.filter((a) => a.candidateId === id).length >= MAX_ALERTS) {
      throw new HttpError(409, `Vous avez déjà ${MAX_ALERTS} alertes : supprimez-en une.`);
    }
    db.alerts.unshift({ ...alert, candidateId: id });
    save();
    return clone(alert);
  },
  async remove(alertId) {
    await delay();
    const { id } = requireRole('CANDIDATE');
    if (!db.alerts.some((a) => a.id === alertId && a.candidateId === id)) throw new HttpError(404, 'Alerte introuvable.');
    db.alerts = db.alerts.filter((a) => a.id !== alertId);
    save();
  },
};

function myCompanyId() {
  const company = recruiterCompany(requireRole('RECRUITER').id);
  if (!company) throw new HttpError(403, 'Créez d’abord votre entreprise.');
  return company.id;
}

export const mockTemplatesApi: TemplatesApi = {
  async list() {
    await delay();
    const companyId = myCompanyId();
    return clone(db.templates.filter((t) => t.offer.companyId === companyId).sort((a, b) => a.name.localeCompare(b.name)));
  },
  async create(jobId, name) {
    await delay();
    assertOwnsJob(requireRole('RECRUITER').id, jobId);
    if (!name.trim()) throw new HttpError(400, 'Le nom du modèle est obligatoire');
    if (name.length > 150) throw new HttpError(400, 'Le nom ne doit pas dépasser 150 caractères');
    const companyId = myCompanyId();
    if (db.templates.filter((t) => t.offer.companyId === companyId).length >= MAX_TEMPLATES) {
      throw new HttpError(409, `Votre entreprise a déjà ${MAX_TEMPLATES} modèles : supprimez-en un.`);
    }
    const template = { id: uuid(), name: name.trim(), offer: clone(findJob(jobId)), createdAt: now() };
    db.templates.push(template);
    save();
    return clone(template);
  },
  async remove(id) {
    await delay();
    const companyId = myCompanyId();
    if (!db.templates.some((t) => t.id === id && t.offer.companyId === companyId)) throw new HttpError(404, 'Modèle introuvable.');
    db.templates = db.templates.filter((t) => t.id !== id);
    save();
  },
};

const NO_RUNNER = 'Le code ne s’exécute pas en mode démonstration.';

const stateOf = (a: MockAttempt): TestState => (a.submittedAt ? 'SUBMITTED' : a.expiresAt < now() ? 'EXPIRED' : 'IN_PROGRESS');
const attemptOf = (jobId: string, candidateId: string) =>
  db.testAttempts.find((a) => a.jobId === jobId && a.candidateId === candidateId);

function testOf(jobId: string) {
  const test = db.tests[jobId];
  if (!test) throw new HttpError(404, 'Cette offre n’a pas de test.');
  return test;
}

function assertNotStarted(jobId: string) {
  if (db.testAttempts.some((a) => a.jobId === jobId)) {
    throw new HttpError(409, 'Un candidat a déjà passé ce test : il ne peut plus changer.');
  }
}

/** Same limits as TestDefinition in job-service. */
function assertValid({ durationMinutes, passScore, skill, questions, exercises = [] }: TechnicalTest) {
  const within = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
  if (!within(durationMinutes, 1, 180)) throw new HttpError(400, 'La durée va de 1 à 180 minutes');
  if (!within(passScore, 0, 100)) throw new HttpError(400, 'La note minimale va de 0 à 100');
  if ((skill?.length ?? 0) > 100) throw new HttpError(400, 'La compétence ne doit pas dépasser 100 caractères');
  if (questions.length > 30) throw new HttpError(400, '30 questions au plus');
  if (exercises.length > 10) throw new HttpError(400, '10 exercices de code au plus');
  if (!questions.length && !exercises.length) throw new HttpError(400, 'Ajoutez au moins une question ou un exercice de code');
  for (const { title, statement, points, languages, cases } of exercises) {
    if (!title.trim() || !statement.trim()) throw new HttpError(400, 'Le titre et l’énoncé sont obligatoires');
    if (!within(points, 1, 20)) throw new HttpError(400, 'Un exercice vaut de 1 à 20 points');
    if (!languages.length) throw new HttpError(400, 'Choisissez au moins un langage');
    if (cases.length > 20 || !cases.some((c) => c.hidden)) throw new HttpError(400, 'Ajoutez au moins un cas caché : eux seuls comptent dans la note');
  }
  for (const { text, options, correct } of questions) {
    if (!text.trim() || text.length > 500) throw new HttpError(400, 'Une question compte de 1 à 500 caractères');
    if (!within(options.length, 2, 6)) throw new HttpError(400, 'Entre 2 et 6 réponses par question');
    if (options.some((o) => !o.trim() || o.length > 200)) throw new HttpError(400, 'Une réponse compte de 1 à 200 caractères');
    if (!within(correct, 0, options.length - 1)) throw new HttpError(400, 'Indiquez la bonne réponse');
  }
}

const toMine = (jobId: string, test: MockTest, attempt?: MockAttempt): MyTest => ({
  jobId,
  durationMinutes: test.durationMinutes,
  questionCount: test.questions.length,
  exerciseCount: test.exercises?.length ?? 0,
  passScore: test.passScore,
  state: attempt ? stateOf(attempt) : 'NOT_STARTED',
  expiresAt: attempt?.expiresAt ?? null,
  score: attempt?.score ?? null,
});

/** BE-JOB-12: one badge per skill, the best passing score; the demo keeps no expiry. */
export function badgesOf(id: string): SkillBadge[] {
  const passed = db.testAttempts.flatMap((a) => {
    const test = db.tests[a.jobId];
    if (a.candidateId !== id || !a.submittedAt || a.score === null || !test?.skill || a.score < test.passScore) return [];
    const level = a.score >= 90 ? ('EXPERT' as const) : a.score >= 75 ? ('ADVANCED' as const) : ('INTERMEDIATE' as const);
    return [{ id: `${a.jobId}:${id}`, skill: test.skill, level, score: a.score, awardedAt: a.submittedAt, expired: false }];
  });
  return passed.sort((a, b) => b.score - a.score).filter((b, i, all) => all.findIndex((x) => x.skill === b.skill) === i);
}

export const mockBadgesApi: BadgesApi = {
  async list(candidateId) {
    await delay(100);
    const id = candidateId ?? requireRole('CANDIDATE').id;
    if (id !== currentAccount().id) requireRole('RECRUITER', 'ADMIN');
    return badgesOf(id);
  },
};

export const mockTestsApi: TestsApi = {
  async get(jobId) {
    await delay();
    assertOwnsJob(requireRole('RECRUITER').id, jobId);
    return db.tests[jobId] ? clone(db.tests[jobId]) : null;
  },
  async save(jobId, test) {
    await delay();
    assertOwnsJob(requireRole('RECRUITER').id, jobId);
    assertValid(test);
    assertNotStarted(jobId);
    const previous = JSON.stringify(db.tests[jobId]);
    db.tests[jobId] = { ...clone(test), skill: test.skill?.trim() || null };
    if (JSON.stringify(db.tests[jobId]) !== previous) scheduledOfferChanged(findJob(jobId));
    save();
    return clone(db.tests[jobId]);
  },
  async remove(jobId) {
    await delay();
    assertOwnsJob(requireRole('RECRUITER').id, jobId);
    assertNotStarted(jobId);
    if (db.tests[jobId]) scheduledOfferChanged(findJob(jobId));
    delete db.tests[jobId];
    save();
  },
  async results(jobId) {
    await delay();
    assertOwnsJob(requireRole('RECRUITER').id, jobId);
    const test = db.tests[jobId];
    if (!test) return [];
    return db.testAttempts
      .filter((a) => a.jobId === jobId)
      .map((a) => ({
        candidateId: a.candidateId,
        state: stateOf(a),
        score: a.score,
        passed: a.score !== null && a.score >= test.passScore,
        submittedAt: a.submittedAt,
        hasCode: Boolean(a.code?.length),
      }));
  },
  async mine(jobIds) {
    await delay();
    const { id } = requireRole('CANDIDATE');
    return jobIds.filter((jobId) => db.tests[jobId]).map((jobId) => toMine(jobId, db.tests[jobId], attemptOf(jobId, id)));
  },
  async start(jobId) {
    await delay();
    const { id } = requireRole('CANDIDATE');
    const test = testOf(jobId);
    if (!db.applications.some((a) => a.jobId === jobId && a.candidateId === id && a.status !== 'WITHDRAWN')) {
      throw new HttpError(403, 'Postulez d’abord à cette offre.');
    }
    let attempt = attemptOf(jobId, id);
    if (!attempt) {
      const expiresAt = new Date(Date.now() + test.durationMinutes * 60_000).toISOString();
      attempt = { jobId, candidateId: id, expiresAt, submittedAt: null, score: null };
      db.testAttempts.push(attempt);
      save();
    }
    if (stateOf(attempt) !== 'IN_PROGRESS') throw new HttpError(409, 'Vous avez déjà passé ce test.');
    return {
      jobId,
      expiresAt: attempt.expiresAt,
      // The position stands for the id: the questions cannot change once an attempt exists.
      questions: test.questions.map((q, i) => ({ id: String(i), text: q.text, options: [...q.options] })),
      exercises: (test.exercises ?? []).map(({ cases, ...e }, i) => ({
        ...clone(e),
        id: String(i),
        examples: cases.filter((c) => !c.hidden).map(({ input, expected }) => ({ input, expected })),
        hiddenCount: cases.filter((c) => c.hidden).length,
      })),
    };
  },
  async submit(jobId, answers, code) {
    await delay();
    const { id } = requireRole('CANDIDATE');
    const test = testOf(jobId);
    const attempt = attemptOf(jobId, id);
    if (!attempt) throw new HttpError(409, 'Démarrez d’abord le test.');
    if (attempt.submittedAt) throw new HttpError(409, 'Vous avez déjà passé ce test.');
    if (Date.now() > Date.parse(attempt.expiresAt) + 5000) throw new HttpError(409, 'Le temps imparti est écoulé.');
    const right = test.questions.filter((q, i) => answers[String(i)] === q.correct).length;
    // The demo has no server to run code: only the questions count.
    attempt.score = test.questions.length ? Math.round((100 * right) / test.questions.length) : 0;
    attempt.code = code;
    attempt.submittedAt = now();
    const application = db.applications.find((a) => a.jobId === jobId && a.candidateId === id && a.status !== 'WITHDRAWN');
    if (application && attempt.score >= test.passScore) applyRule(application, 'TEST_PASSED');
    save();
    return toMine(jobId, test, attempt);
  },
  async run() {
    await delay();
    requireRole('CANDIDATE');
    throw new HttpError(503, NO_RUNNER);
  },
  async tryOut() {
    await delay();
    requireRole('RECRUITER');
    throw new HttpError(503, NO_RUNNER);
  },
  async submissions(jobId, candidateId) {
    await delay();
    assertOwnsJob(requireRole('RECRUITER').id, jobId);
    const attempt = attemptOf(jobId, candidateId);
    if (!attempt) throw new HttpError(404, 'Ce candidat n’a pas passé le test.');
    return (testOf(jobId).exercises ?? []).map((e, i) => {
      const answer = attempt.code?.find((c) => c.exerciseId === String(i));
      return { exerciseId: String(i), title: e.title, points: e.points, language: answer?.language ?? null, code: answer?.code ?? null, cases: [] };
    });
  },
};
