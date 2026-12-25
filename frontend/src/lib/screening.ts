import type { ScreeningReply } from '../api/applications';
import type { ScreeningQuestion } from '../types';

/** Réponses saisies, par question. */
export type Answers = Record<string, string>;

export const unansweredQuestion = (questions: ScreeningQuestion[], answers: Answers) =>
  questions.find((q) => q.required && !answers[q.id]?.trim());

export const toReplies = (questions: ScreeningQuestion[], answers: Answers): ScreeningReply[] =>
  questions.flatMap((q) => (answers[q.id]?.trim() ? [{ questionId: q.id, answer: answers[q.id].trim() }] : []));
