import type { PracticeCriterion, PracticeDifficulty, PracticeType } from '../api/coaching';

/** Textes de la simulation d'entretien (AI-INT-04). */

export const PRACTICE_TYPE: Record<PracticeType, { label: string; hint: string }> = {
  MIXED: { label: 'Complet', hint: 'Compétences, parcours et motivation, comme un premier entretien.' },
  HR: { label: 'RH', hint: 'Présentation, parcours, motivation et travail en équipe.' },
  TECHNICAL: { label: 'Technique', hint: 'Les compétences de l’offre, y compris celles qui manquent à votre CV.' },
};

export const PRACTICE_DIFFICULTY: Record<PracticeDifficulty, { label: string; hint: string }> = {
  EASY: { label: 'Débutant', hint: 'Questions simples, une relance au plus.' },
  STANDARD: { label: 'Intermédiaire', hint: 'Questions précises, avec des relances.' },
  HARD: { label: 'Exigeant', hint: 'Le recruteur insiste et vous demande de justifier vos choix.' },
};

/** `label` : le critère ; `fix` : comment le corriger ; `exercise` : à faire avant la prochaine simulation. */
export const PRACTICE_CRITERION: Record<PracticeCriterion, { label: string; fix: string; exercise: string }> = {
  RELEVANCE: {
    label: 'Répondre à la question posée',
    fix: 'Reprenez les mots de la question dès la première phrase, puis donnez votre idée principale.',
    exercise: 'Relisez la question, puis écrivez en une seule phrase ce que le recruteur veut savoir.',
  },
  EXAMPLE: {
    label: 'Donner un exemple vécu',
    fix: 'Partez d’une situation précise : où, quand, et ce que vous aviez à faire.',
    exercise: 'Préparez trois situations de votre parcours : chacune peut servir pour plusieurs questions.',
  },
  RESULT: {
    label: 'Donner un résultat',
    fix: 'Terminez par ce qui a changé grâce à vous, avec un chiffre si possible : temps gagné, clients servis, erreurs évitées.',
    exercise: 'Pour chacune de vos situations, notez un résultat et le chiffre qui le montre.',
  },
  OWNERSHIP: {
    label: 'Dire votre part personnelle',
    fix: 'Dites « je » pour vos actions, et gardez « nous » pour ce que l’équipe a fait ensemble.',
    exercise: 'Redites votre réponse en remplaçant chaque « on » par la personne qui a vraiment agi.',
  },
  SKILLS: {
    label: 'Nommer la compétence demandée',
    fix: 'Citez la compétence visée par la question, et dites à quoi elle vous a servi.',
    exercise: 'Pour chaque compétence de l’offre, préparez une phrase : où vous l’avez utilisée, et pour quoi.',
  },
  DEVELOPMENT: {
    label: 'Développer la réponse',
    fix: 'Visez une minute à l’oral, ou 40 mots par écrit : la situation, vos actions, le résultat.',
    exercise: 'Répondez à voix haute avec un chronomètre, jusqu’à tenir une minute sans vous répéter.',
  },
};

/** Page de l'offre d'une simulation ; `external` : une offre d'un autre site, suivie par le candidat (AI-TRACK-02). */
export const offerPath = (jobId: string, external?: boolean) => (external ? `/candidate/tracker/${jobId}` : `/candidate/jobs/${jobId}`);
export const practicePath = (jobId: string, external?: boolean) => (external ? `/candidate/tracker/${jobId}/practice` : `/candidate/practice/${jobId}`);
