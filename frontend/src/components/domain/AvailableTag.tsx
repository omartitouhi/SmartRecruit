import { isAvailable } from '../../api/candidates';
import { AVAILABILITY } from '../../lib/format';
import type { CandidateView } from '../../types';
import { Tag } from '../ui/Tag';

/** Badge « Disponible » montré aux recruteurs quand le candidat cherche activement (FE-USER-12). */
export function AvailableTag({ candidate }: { candidate: CandidateView | null | undefined }) {
  if (!isAvailable(candidate)) return null;
  return <Tag tone={AVAILABILITY.ACTIVE.tone}>{AVAILABILITY.ACTIVE.label}</Tag>;
}
