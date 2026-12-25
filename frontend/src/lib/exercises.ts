import type { CodeAnswer, CodeLanguage, ExerciseDefinition, OpenExercise } from '../types';
import { DEFAULT_STARTER } from './code';

const MAX_VISIBLE = 5;

/** Travail en cours sur un exercice : un code par langage, pour qu'un changement d'avis ne perde rien. */
export interface ExerciseDraft {
  language: CodeLanguage;
  code: Partial<Record<CodeLanguage, string>>;
}

export const starterOf = (exercise: OpenExercise, language: CodeLanguage) => exercise.starters[language] || DEFAULT_STARTER[language];

export const emptyDraft = (exercise: OpenExercise): ExerciseDraft => ({ language: exercise.languages[0], code: {} });

/** Ce qui sera noté, ou null tant que le code de départ n'a pas changé. */
export function answerOf(exercise: OpenExercise, draft: ExerciseDraft): CodeAnswer | null {
  const code = draft.code[draft.language];
  if (!code?.trim() || code === starterOf(exercise, draft.language)) return null;
  return { exerciseId: exercise.id, language: draft.language, code };
}

/** Un exemple visible et un cas caché : le minimum pour essayer et pour noter. */
export const newExercise = (): ExerciseDefinition => ({
  title: '', statement: '', points: 5, languages: ['PYTHON', 'JAVASCRIPT'], starters: {},
  cases: [{ input: '', expected: '', hidden: false }, { input: '', expected: '', hidden: true }],
});

/** Ce qui manque à un exercice avant de l'enregistrer. */
export function exerciseIssue({ title, statement, points, languages, cases }: ExerciseDefinition) {
  if (!title.trim() || !statement.trim()) return 'donnez un titre et un énoncé.';
  if (!Number.isInteger(points) || points < 1 || points > 20) return 'les points vont de 1 à 20.';
  if (!languages.length) return 'choisissez au moins un langage.';
  if (cases.some((c) => !c.expected.trim())) return 'complétez le résultat attendu de chaque cas.';
  if (!cases.some((c) => c.hidden)) return 'gardez au moins un cas caché : eux seuls comptent dans la note.';
  if (cases.filter((c) => !c.hidden).length > MAX_VISIBLE) return 'montrez 5 exemples au plus.';
  return null;
}
