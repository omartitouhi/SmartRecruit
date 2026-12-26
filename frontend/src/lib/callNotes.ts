import type { CallDraft } from '../api/callNotes';
import { OPINION_MAX } from './evaluation';

/** Début d'avis à corriger, une ligne par question ; jamais une note ni une recommandation. */
export function suggestedOpinion({ points }: CallDraft) {
  const lines = points.map(({ summary, quote }) => `- ${summary ?? `« ${quote.text} »`}`);
  // Whole lines only: a sentence cut in the middle would have to be read again in the transcript.
  while (lines.join('\n').length > OPINION_MAX) lines.pop();
  return lines.join('\n');
}

/** Un passage dans la page, pour y mener depuis une citation. */
export const passageAnchor = (id: string) => `passage-${id}`;
