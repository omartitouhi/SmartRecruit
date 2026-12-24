import { applicationsApi } from '../../api/applications';
import { useAsync } from '../../lib/useAsync';

/** FE-APP-11 — résumé IA d'une candidature, repliable ; rien s'il est indisponible (CV non analysé, IA arrêtée). */
export function ApplicationSummaryCard({ candidateId, jobId }: { candidateId: string; jobId: string }) {
  const summary = useAsync(async () => applicationsApi.summary(candidateId, jobId), [candidateId, jobId]);
  if (!summary.data) return null;
  const { profile, strengths, concerns } = summary.data;
  return (
    // The card is a clickable row: folding the summary must not select it.
    <details className="ai-summary" open onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <summary>Résumé IA</summary>
      <ul>
        <li>{profile}</li>
        <li>{strengths}</li>
        <li>{concerns}</li>
      </ul>
    </details>
  );
}
