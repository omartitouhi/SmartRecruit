import type { FirstInterviewAspect, FirstInterviewLevel, FirstInterviewQuestion, FirstInterviewSummary } from '../types';
import type { Tone } from './format';

export const MAX_QUESTIONS = 8;
export const CRITERION_MAX = 60;
export const QUESTION_MAX = 500;
export const ANSWER_MAX = 3000;
export const REVIEW_MAX = 2000;
export const DAYS_TO_ANSWER = { min: 2, max: 30 };
export const RETENTION = [30, 90, 180, 365];

/** Ce que contiennent les réponses à un critère ; ce n'est pas une note du candidat. */
export const LEVEL: Record<FirstInterviewLevel, { label: string; tone: Tone }> = {
  SOLID: { label: 'Réponse étayée', tone: 'green' },
  PARTIAL: { label: 'Réponse partielle', tone: 'yellow' },
  WEAK: { label: 'Peu d’éléments', tone: 'grey' },
  TO_CHECK: { label: 'À lire vous-même', tone: 'blue' },
  NONE: { label: 'Sans réponse', tone: 'grey' },
};

export const ASPECT: Record<FirstInterviewAspect, string> = {
  SITUATION: 'une situation précise',
  ROLE: 'ce que la personne a fait elle-même',
  ACTION: 'une action',
  RESULT: 'un résultat',
  EXPLANATION: 'une explication',
  LINK_TO_JOB: 'un lien avec le poste',
  DETAIL: 'plus de détails',
};

/** Où en est l'entretien, pour l'équipe. */
export function summaryTag({ status, mode, expired, reviewed }: FirstInterviewSummary): { label: string; tone: Tone } {
  if (status === 'ERASED') return { label: 'Premier entretien effacé', tone: 'grey' };
  if (status === 'COMPLETED') {
    if (reviewed) return { label: 'Premier entretien lu', tone: 'green' };
    return { label: mode === 'AI' ? 'Premier entretien à lire' : 'Premier entretien à lire (sans IA)', tone: 'blue' };
  }
  if (expired) return { label: 'Premier entretien expiré', tone: 'grey' };
  return { label: status === 'INVITED' ? 'Invité au premier entretien' : 'Premier entretien en cours', tone: 'yellow' };
}

/** Sujets qu'un recruteur n'a pas le droit d'aborder, ou qui n'ont pas de lien avec le poste. */
const PRIVATE_TOPICS = /(?<![\wà-ÿ])(enfants?|mari[ée]*s?|c[ée]libataire|enceinte|grossesse|famille|familiale|religi\w+|origines?|nationalit[ée]|[âa]ge|sant[ée]|maladie|handicap|syndica\w+|politique|orientation sexuelle)(?![\wà-ÿ])/i;

export const isPrivateTopic = (text: string) => PRIVATE_TOPICS.test(text);

/** Messages par question, vide si tout va bien. */
export function questionErrors(questions: FirstInterviewQuestion[]) {
  const seen = new Set<string>();
  return questions.map(({ criterion, text }) => {
    const key = criterion.trim().toLowerCase();
    const repeated = seen.has(key);
    seen.add(key);
    return {
      criterion: !key ? 'Nommez le critère.' : repeated ? 'Ce critère est déjà utilisé : choisissez-en un autre.' : undefined,
      text: text.trim() ? undefined : 'Écrivez la question.',
    };
  });
}
