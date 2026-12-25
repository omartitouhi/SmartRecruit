// Stand-in for the adaptive simulation of ai-service (AI-INT-04): same rules for the follow-ups, the criteria and the
// comparison with the last report. Simplified: the difficulty changes the follow-ups, not the wording of the questions.

import type {
  NextQuestion, PracticeAnswer, PracticeCriterion, PracticeExchange, PracticeOptions, PracticeQuestion, PracticeReport, PracticeSession,
} from '../coaching';

const MIN_WORDS = 40;
const FOLLOW_UPS = { EASY: 1, STANDARD: 3, HARD: 5 } as const;
const IN_A_ROW = { EASY: 1, STANDARD: 1, HARD: 2 } as const;
const NOT_A_STORY = /vous attire|priorisez-vous|premières semaines|tenez-vous à jour|connaissez-vous/i;
const LONGER = 'Pouvez-vous détailler un peu plus votre réponse ?';
const CHALLENGES = ['Avec le recul, que feriez-vous autrement ?', 'Quelle autre solution avez-vous envisagée, et pourquoi l’avez-vous écartée ?'];

const matches = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

/** What can be measured in the answer to a question; null if skipped. */
export function answerChecks({ question, skills, answer }: Omit<PracticeAnswer, 'followUp'>) {
  if (!answer.trim()) return null;
  const text = answer.toLowerCase();
  const example = /par exemple|j['’]ai|un projet|chez|nous avons/.test(text);
  const named = skills.some((s) => text.includes(s.toLowerCase()));
  const shared = question.toLowerCase().split(/[^a-zà-ÿ0-9+#]+/).some((w) => w.length > 5 && text.includes(w));
  return {
    relevant: example || named || shared,
    long: answer.trim().split(/\s+/).length >= MIN_WORDS,
    example,
    result: /\d|résultat|gagn|réduit|amélior|appris/.test(text),
    named,
    mine: matches(text, /(^|[^a-zà-ÿ])(je|moi|mon|ma|mes|j['’])/g) > matches(text, /(^|[^a-zà-ÿ])(on|nous|notre|nos)(?![a-zà-ÿ])/g),
  };
}

/** Each question with its whole answer: what a follow-up adds counts for its question. */
function byQuestion<T extends NextQuestion & { answer: string }>(exchanges: T[]) {
  const questions: { at: number; item: T }[] = [];
  exchanges.forEach((e, at) => {
    const main = questions.at(-1);
    if (e.followUp && main) main.item = { ...main.item, answer: `${main.item.answer}\n${e.answer}` };
    else questions.push({ at, item: e });
  });
  return questions;
}

function firstGap(question: string, checks: NonNullable<ReturnType<typeof answerChecks>>, asked: string[], challenges: string[] = []) {
  if (!checks.relevant) return null;
  const story = !NOT_A_STORY.test(question);
  const options = [
    ...(story && !checks.example ? ['Pouvez-vous me donner un exemple précis : où était-ce, et qu’avez-vous fait vous-même ?'] : []),
    ...(story && !checks.result ? ['Et quel a été le résultat ? Donnez-moi un chiffre si vous en avez un.'] : []),
    ...(checks.long ? [] : [LONGER]),
    ...(story ? challenges : []),
  ];
  return options.find((text) => !asked.includes(text)) ?? null;
}

/** Follow-up of the first interview of a company (AI-INT-05). */
export function followUpFor(question: string, answer: string, asked: string[]) {
  const checks = answerChecks({ question, skills: [], answer });
  return checks && firstGap(question, checks, asked);
}

export function nextMockQuestion(plan: PracticeQuestion[], { difficulty }: PracticeOptions, exchanges: (NextQuestion & { answer: string })[]): NextQuestion | null {
  const last = exchanges.at(-1);
  if (!last) return { ...plan[0], followUp: false };
  const asked = exchanges.filter((e) => !e.followUp).length;
  const inARow = exchanges.length - 1 - exchanges.findLastIndex((e) => !e.followUp);
  const main = byQuestion(exchanges).at(-1)!.item;
  const checks = last.answer.trim() ? answerChecks(main) : null;
  if (checks && exchanges.length - asked < FOLLOW_UPS[difficulty] && inARow < IN_A_ROW[difficulty]) {
    const question = firstGap(main.question, checks, exchanges.map((e) => e.question), difficulty === 'HARD' ? CHALLENGES : []);
    if (question) return { category: last.category, question, skills: last.skills, followUp: true };
  }
  const planned = plan[asked];
  if (!planned) return null;
  const cited = planned.skills.find((s) => exchanges.some((e) => e.answer.toLowerCase().includes(s.toLowerCase())));
  return { ...planned, question: cited ? `Vous avez cité ${cited} tout à l’heure. ${planned.question}` : planned.question, followUp: false };
}

const ORDER: PracticeCriterion[] = ['RELEVANCE', 'EXAMPLE', 'RESULT', 'OWNERSHIP', 'SKILLS', 'DEVELOPMENT'];

function criteriaOf(item: PracticeExchange): Partial<Record<PracticeCriterion, boolean>> {
  const checks = answerChecks(item);
  if (!checks?.relevant) return { RELEVANCE: false };
  return {
    RELEVANCE: true,
    DEVELOPMENT: checks.long,
    ...(NOT_A_STORY.test(item.question) ? {} : { EXAMPLE: checks.example, RESULT: checks.result, OWNERSHIP: checks.mine }),
    ...(item.skills.length ? { SKILLS: checks.named } : {}),
  };
}

export function buildMockReport(session: PracticeSession, jobTitle: string, createdAt: string, previous?: PracticeReport): PracticeReport {
  const { exchanges } = session;
  const checked = byQuestion(exchanges).map(({ at, item }) => ({ at, found: criteriaOf(item) }));
  const criteria = ORDER.flatMap((criterion) => {
    const results = checked.filter(({ found }) => criterion in found);
    const old = previous?.criteria.find((c) => c.criterion === criterion);
    const met = results.filter(({ found }) => found[criterion]).length;
    return results.length ? [{ criterion, met, total: results.length, previousMet: old?.met ?? null, previousTotal: old?.total ?? null }] : [];
  });
  const priorities = criteria
    .filter((c) => c.met < c.total)
    .sort((a, b) => a.met / a.total - b.met / b.total)
    .slice(0, 3)
    .map(({ criterion }) => ({
      criterion,
      exchange: checked.filter(({ found }) => found[criterion] === false).reduce((a, b) => (exchanges[b.at].score < exchanges[a.at].score ? b : a)).at,
      recurring: Boolean(previous?.priorities.some((p) => p.criterion === criterion)),
    }));
  return {
    ...session,
    id: null,
    jobTitle,
    createdAt,
    score: Math.round(exchanges.reduce((sum, e) => sum + e.score, 0) / exchanges.length),
    previousScore: previous?.score ?? null,
    criteria,
    priorities,
    skillsToReview: [...new Set(exchanges.filter((e) => !e.followUp && e.score < 50).flatMap((e) => e.skills))],
  };
}
