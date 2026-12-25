import { firstInterviewsApi } from '../../api/firstInterviews';
import { pluralize } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

/** FE-AIINT-01 — annoncé sur l'offre, avant toute candidature. */
export function FirstInterviewAnnouncement({ jobId }: { jobId: string }) {
  // The page stays usable if application-service does not answer.
  const announcement = useAsync(() => firstInterviewsApi.announcement(jobId).catch(() => null), [jobId]).data;
  if (!announcement?.enabled) return null;
  const { questions, daysToAnswer, retentionDays } = announcement;
  return (
    <section className="detail-section" aria-labelledby="first-interview-title">
      <h2 className="section-title" id="first-interview-title">
        Premier entretien avec une IA, ou sans
      </h2>
      <p>
        {`Après votre candidature, l’entreprise peut vous inviter à un premier entretien : ${pluralize(questions, 'question')}, ${daysToAnswer} jours pour répondre quand vous voulez.`}
      </p>
      <ul className="career">
        <li>Une IA pose les questions et relance si besoin. Un recruteur lit vos réponses et décide.</li>
        <li>Vous pouvez répondre aux mêmes questions sans IA, sur un formulaire.</li>
        <li>Votre voix, vos émotions, votre personnalité et votre apparence ne sont jamais évaluées.</li>
        <li>{`Vos réponses sont effacées ${retentionDays} jours après l’entretien.`}</li>
      </ul>
    </section>
  );
}
