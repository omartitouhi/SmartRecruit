import type { ScreeningAnswer } from '../../types';
import { Tag } from '../ui/Tag';

const text = (answer: string | null) => (answer === 'YES' ? 'Oui' : answer === 'NO' ? 'Non' : answer ?? 'Sans réponse');

/** FE-JOB-14 : réponses de présélection ; celles qui ne sont pas attendues sont signalées à l'entreprise. */
export function ScreeningAnswers({ answers }: { answers?: ScreeningAnswer[] }) {
  if (!answers?.length) return null;
  return (
    <>
      <h3 className="detail-sub">Présélection</h3>
      <dl className="props">
        {answers.map((a) => (
          <div className="props__row" key={a.questionId}>
            <dt>{a.question}</dt>
            <dd>
              {text(a.answer)} {a.matches === false && <Tag tone="yellow">Hors critères</Tag>}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}
