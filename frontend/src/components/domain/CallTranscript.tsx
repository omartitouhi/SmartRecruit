import type { CallPassage } from '../../api/callNotes';
import { passageAnchor } from '../../lib/callNotes';
import { formatTime } from '../../lib/format';

/** Les passages d'une même personne qui se suivent forment une seule prise de parole. */
function turnsOf(passages: CallPassage[]) {
  const turns: CallPassage[][] = [];
  for (const passage of passages) {
    const last = turns.at(-1);
    if (last && last[0].candidate === passage.candidate) last.push(passage);
    else turns.push([passage]);
  }
  return turns;
}

/** FE-NOTES-02 — l'entretien, tel qu'il a été transcrit. */
export function CallTranscript({ passages, viewer }: { passages: CallPassage[]; viewer: 'candidate' | 'recruiter' }) {
  const names = viewer === 'candidate' ? { candidate: 'Vous', company: 'Recruteur' } : { candidate: 'Candidat', company: 'Recruteur' };
  return (
    <ol className="transcript">
      {turnsOf(passages).map((turn) => (
        <li key={turn[0].id} data-side={turn[0].candidate ? 'candidate' : 'company'}>
          <p className="transcript__who">
            <span className="cell-strong">{turn[0].candidate ? names.candidate : names.company}</span>{' '}
            <span className="muted">{formatTime(turn[0].saidAt)}</span>
          </p>
          <p className="transcript__text" translate="no">
            {turn.map((passage) => (
              <span key={passage.id} id={passageAnchor(passage.id)}>
                {passage.text}{' '}
              </span>
            ))}
          </p>
        </li>
      ))}
    </ol>
  );
}
