import type { BiasFinding } from '../../api/jobAssistant';
import { Alert } from '../ui/States';

export interface FieldBias {
  label: string;
  text: string;
  finding: BiasFinding;
}

const CONTEXT = 40;

/** FE-JOB-10 : passages à risque surlignés dans leur phrase, avec la reformulation proposée. */
export function BiasWarnings({ findings }: { findings: FieldBias[] }) {
  if (!findings.length) return <Alert tone="success">Aucune formulation à risque trouvée.</Alert>;
  return (
    <Alert tone="warning" title="Formulations à revoir">
      <ul className="bias-list">
        {findings.map(({ label, text, finding: f }) => (
          <li key={`${label}-${f.start}`}>
            <span className="muted">{label} : </span>
            {f.start > CONTEXT && '…'}
            {text.slice(Math.max(0, f.start - CONTEXT), f.start)}
            <mark>{text.slice(f.start, f.end)}</mark>
            {text.slice(f.end, f.end + CONTEXT)}
            {f.end + CONTEXT < text.length && '…'}
            <div className="muted">{f.suggestion}</div>
          </li>
        ))}
      </ul>
    </Alert>
  );
}
