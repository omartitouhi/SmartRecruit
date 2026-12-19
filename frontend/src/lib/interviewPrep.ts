import type { InterviewQuestion, InterviewQuestionCategory } from '../types';

/** Catégories des questions d'entretien (AI-INT-01), dans l'ordre renvoyé par l'IA. */
export const QUESTION_CATEGORIES: { id: InterviewQuestionCategory; label: string }[] = [
  { id: 'TECHNIQUE', label: 'Technique' },
  { id: 'EXPERIENCE', label: 'Expérience' },
  { id: 'COMPETENCES_MANQUANTES', label: 'Compétences manquantes' },
  { id: 'COMPORTEMENTAL', label: 'Comportemental' },
];

/** Questions regroupées par catégorie, catégories vides omises. */
export function groupQuestions(questions: InterviewQuestion[]) {
  return QUESTION_CATEGORIES.map((c) => ({ ...c, questions: questions.filter((q) => q.category === c.id) })).filter(
    (g) => g.questions.length > 0,
  );
}

/** Texte de « Tout copier » : une section par catégorie, questions numérotées. */
export function questionsAsText(questions: InterviewQuestion[], title?: string) {
  let n = 0;
  const sections = groupQuestions(questions).map(
    (g) => `${g.label}\n${g.questions.map((q) => `${++n}. ${q.question}`).join('\n')}`,
  );
  return [title, ...sections].filter(Boolean).join('\n\n');
}
