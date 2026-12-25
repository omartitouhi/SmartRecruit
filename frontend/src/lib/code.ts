import type { CodeLanguage, ReviewedExercise, RunStatus } from '../types';

export const CODE_LANGUAGES: CodeLanguage[] = ['PYTHON', 'JAVASCRIPT', 'PHP', 'SQL'];

export const CODE_LANGUAGE_LABEL: Record<CodeLanguage, string> = { PYTHON: 'Python', JAVASCRIPT: 'JavaScript', PHP: 'PHP', SQL: 'SQL' };

export const CODE_EXTENSION: Record<CodeLanguage, string> = { PYTHON: 'py', JAVASCRIPT: 'js', PHP: 'php', SQL: 'sql' };

/** Code proposé quand l'entreprise n'en donne pas : montre comment lire l'entrée et écrire le résultat. */
export const DEFAULT_STARTER: Record<CodeLanguage, string> = {
  PYTHON: 'line = input()\nprint(line)\n',
  JAVASCRIPT: 'const line = readLine();\nconsole.log(line);\n',
  PHP: '<?php\n$line = trim(fgets(STDIN));\necho $line, PHP_EOL;\n',
  SQL: 'SELECT 1;\n',
};

/** Comment un programme reçoit son entrée, par langage. */
export const INPUT_HELP: Record<CodeLanguage, string> = {
  PYTHON: 'Votre programme lit l’entrée avec input() et affiche le résultat avec print().',
  JAVASCRIPT: 'Votre programme lit une ligne avec readLine(), ou toute l’entrée avec readInput(), et affiche le résultat avec console.log().',
  PHP: 'Votre programme lit l’entrée avec fgets(STDIN) et affiche le résultat avec echo.',
  SQL: 'Les tables de l’entrée sont créées avant votre requête. Le résultat s’affiche ligne par ligne, colonnes séparées par |.',
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  OK: 'Terminé',
  ERROR: 'Erreur',
  TIMEOUT: 'Temps dépassé',
  MEMORY_LIMIT: 'Mémoire dépassée',
  OUTPUT_LIMIT: 'Trop de texte affiché',
};

export const VERDICT_LABEL: Record<ReviewedExercise['cases'][number]['verdict'], string> = {
  ...RUN_STATUS_LABEL,
  PASSED: 'Réussi',
  WRONG: 'Résultat différent',
};

/** Même comparaison que le serveur : les espaces en fin de ligne et de texte ne se voient pas. */
export function sameOutput(a: string, b: string) {
  const clean = (text: string) => text.trimEnd().split(/\r?\n/).map((line) => line.trimEnd()).join('\n');
  return clean(a) === clean(b);
}
