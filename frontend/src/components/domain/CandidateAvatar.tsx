import { candidatesApi, fullName } from '../../api/candidates';
import { useBlobUrl } from '../../lib/useBlobUrl';
import type { CandidateView } from '../../types';
import { Avatar } from '../ui/Avatar';

const load = (photoUrl: string) => candidatesApi.getPhoto(photoUrl);

/** FE-USER-08 — photo du candidat, ou ses initiales ; « ? » si le compte est supprimé ou le profil indisponible. */
export function CandidateAvatar({ candidate, size }: { candidate: CandidateView | null; size?: 'lg' }) {
  const live = candidate && !candidate.deleted ? candidate : null;
  const photo = useBlobUrl(live?.photoUrl ?? null, load);
  return <Avatar name={live ? fullName(live) : '?'} photoUrl={photo.url} size={size} />;
}
