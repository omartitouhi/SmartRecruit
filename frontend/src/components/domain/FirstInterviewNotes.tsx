import { ASPECT, LEVEL } from '../../lib/firstInterview';
import type { FirstInterviewNote } from '../../types';
import { Tag } from '../ui/Tag';

/** AI-INT-05 — ce que les réponses à un critère contiennent ; ni note, ni recommandation. */
export function FirstInterviewNoteView({ note }: { note: FirstInterviewNote }) {
  const { label, tone } = LEVEL[note.level];
  return (
    <div className="first-interview__note">
      <p>
        <Tag tone={tone}>{label}</Tag>
      </p>
      {note.evidence.length > 0 && (
        <ul className="career">
          {note.evidence.map(({ quote, shows }) => (
            <li key={quote}>
              <q>{quote}</q> <span className="muted">{`montre ${ASPECT[shows]}`}</span>
            </li>
          ))}
        </ul>
      )}
      {note.missing.length > 0 && <p className="muted">{`Il manque : ${note.missing.map((aspect) => ASPECT[aspect]).join(', ')}.`}</p>}
      {note.level === 'TO_CHECK' && <p className="muted">Les règles n’ont pas su lire cette réponse : elle peut être très bonne.</p>}
    </div>
  );
}
