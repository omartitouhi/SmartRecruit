import { Link } from 'react-router-dom';
import { REJECTION_REASON } from '../../lib/rejection';
import type { Application } from '../../types';
import { Alert } from '../ui/States';
import { Tag } from '../ui/Tag';

/** FE-APP-07 — motif du refus lu par le candidat, avec les compétences manquantes ; rien sans motif enregistré. */
export function RejectionNotice({ application }: { application: Application }) {
  const entry = application.statusHistory.find((h) => h.status === 'REJECTED');
  if (application.status !== 'REJECTED' || !entry?.rejectionReason) return null;
  const missing = entry.missingSkills ?? [];
  return (
    <Alert tone="neutral" title={`Motif : ${REJECTION_REASON[entry.rejectionReason].label.toLowerCase()}`}>
      <p>{REJECTION_REASON[entry.rejectionReason].candidate}</p>
      {missing.length > 0 && (
        <div className="tag-list">
          {missing.map((skill) => (
            <Tag key={skill}>{skill}</Tag>
          ))}
        </div>
      )}
      {entry.rejectionReason === 'SKILLS' && (
        <p>
          <Link className="text-link" to={`/candidate/match/${application.jobId}`}>
            Voir comment progresser
          </Link>
        </p>
      )}
    </Alert>
  );
}
