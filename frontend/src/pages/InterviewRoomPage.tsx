import { useParams } from 'react-router-dom';
import { interviewRoomApi } from '../api/interviewRoom';
import { useAuth } from '../auth/context';
import { VideoMeeting } from '../components/domain/VideoMeeting';
import { ButtonLink } from '../components/ui/Button';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/States';
import { INTERVIEW_TYPE_LABEL } from '../lib/format';
import { useAsync, useDocumentTitle } from '../lib/useAsync';

/** FE-INT-06 — salle de visio d'un entretien. Candidat et recruteurs. */
export function InterviewRoomPage() {
  useDocumentTitle('Salle d’entretien');
  const { applicationId = '' } = useParams();
  const { account } = useAuth();
  const info = useAsync(() => interviewRoomApi.info(applicationId), [applicationId]);
  const recruiter = account?.role === 'RECRUITER';
  const back = !recruiter
    ? `/candidate/applications?id=${applicationId}`
    : info.data
      ? `/recruiter/jobs/${info.data.jobId}/candidates?id=${applicationId}`
      : '/recruiter';

  if (info.error) {
    return (
      <div className="page page--doc">
        {info.error.status === 409 ? (
          <EmptyState title="Pas de salle pour cet entretien" action={<ButtonLink to={back}>Voir la candidature</ButtonLink>}>
            {info.error.message}
          </EmptyState>
        ) : (
          <ErrorState error={info.error} onRetry={info.reload} />
        )}
      </div>
    );
  }
  if (!info.data) return <PageSkeleton />;
  const room = info.data;
  return (
    <VideoMeeting
      room={{
        ...room,
        id: applicationId,
        title: room.type ? INTERVIEW_TYPE_LABEL[room.type] : 'Entretien',
        about: [recruiter ? room.candidateName : null, room.jobTitle],
        api: interviewRoomApi,
        back: { to: back, label: 'Voir la candidature' },
        texts: recruiter
          ? {
              lobby: 'Le candidat vous voit sous le nom de votre entreprise. L’appel n’est pas enregistré.',
              over: 'Cet entretien est terminé, la salle est fermée.',
              waiting: 'Le candidat n’est pas encore là.',
              left: null,
            }
          : {
              lobby: 'L’appel n’est pas enregistré. Le recruteur est prévenu dès que vous entrez.',
              over: 'Cet entretien est terminé, la salle est fermée.',
              waiting: 'Le recruteur n’est pas encore là.',
              left: 'Le recruteur vous répondra dans le suivi de votre candidature.',
            },
        evaluated: recruiter ? room : null,
        noted: true,
      }}
    />
  );
}
