import { useParams } from 'react-router-dom';
import { mentoringApi } from '../api/mentoring';
import { useAuth } from '../auth/context';
import { VideoMeeting } from '../components/domain/VideoMeeting';
import { ButtonLink } from '../components/ui/Button';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/States';
import { MENTORING_KIND_LABEL } from '../lib/mentoring';
import { useAsync, useDocumentTitle } from '../lib/useAsync';

/** FE-MENT-03 — la séance de mentorat, dans la même salle de visio qu'un entretien. */
export function MentoringRoomPage() {
  useDocumentTitle('Séance de mentorat');
  const { sessionId = '' } = useParams();
  const { account } = useAuth();
  const info = useAsync(() => mentoringApi.roomInfo(sessionId), [sessionId]);
  const mentor = account?.role === 'RECRUITER';
  const back = { to: mentor ? '/recruiter/mentoring' : '/candidate/mentoring', label: 'Voir mes séances' };

  if (info.error) {
    return (
      <div className="page page--doc">
        {info.error.status === 409 || info.error.status === 404 ? (
          <EmptyState title="Cette séance n’a pas lieu" action={<ButtonLink to={back.to}>{back.label}</ButtonLink>}>
            {info.error.message}
          </EmptyState>
        ) : (
          <ErrorState error={info.error} onRetry={info.reload} />
        )}
      </div>
    );
  }
  if (!info.data) return <PageSkeleton />;
  return (
    <VideoMeeting
      room={{
        ...info.data,
        title: MENTORING_KIND_LABEL[info.data.kind],
        about: [info.data.otherName],
        api: mentoringApi.room,
        back,
        texts: {
          lobby: 'L’appel n’est pas enregistré. L’autre personne est prévenue dès que vous entrez.',
          over: 'Cette séance est terminée, la salle est fermée.',
          waiting: mentor ? 'Le candidat n’est pas encore là.' : 'Votre mentor n’est pas encore là.',
          left: mentor ? 'Écrivez vos conseils au candidat depuis vos séances.' : 'Votre mentor peut vous écrire ses conseils. Vous les retrouverez dans vos séances.',
        },
        evaluated: null,
      }}
    />
  );
}
