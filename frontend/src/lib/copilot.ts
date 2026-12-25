import type { CopilotLimitation, CopilotSource } from '../api/copilot';

/** Émis quand le copilote a modifié des candidatures : la page affichée recharge les siennes. */
export const APPLICATIONS_CHANGED_EVENT = 'smartrecruit:applications-changed';

/** Offre dont parle la page affichée, côté recruteur. */
export const jobOfPath = (pathname: string) => /^\/recruiter\/jobs\/([0-9a-f-]{36})(?:\/|$)/i.exec(pathname)?.[1];

export function sourceLink(source: CopilotSource): string {
  if (source.kind === 'OFFER') return `/recruiter/jobs/${source.jobId}/candidates`;
  if (source.kind === 'APPLICATION') return `/recruiter/jobs/${source.jobId}/candidates?id=${source.applicationId}`;
  return `/recruiter/talents?id=${source.candidateId}`;
}

/** Réponse découpée : du texte, et les sources citées à la place de leur référence `[C-1a2b3c4d]`. */
export function splitReply(reply: string, sources: CopilotSource[]): (string | CopilotSource)[] {
  return reply
    .split(/(\[[OCT]-[0-9a-f]{8}\])/)
    .filter(Boolean)
    .map((part) => sources.find((s) => `[${s.ref}]` === part) ?? part);
}

export const LIMITATION: Record<CopilotLimitation, string> = {
  RULES_ENGINE:
    'Copilote sans modèle de langage : il reconnaît seulement les demandes courantes. Pour une vraie conversation, mettez AI_ENGINE=llm et OPENROUTER_API_KEY dans le fichier .env, puis relancez le service IA.',
  NO_KEY:
    'Aucune clé de modèle de langage : le copilote reconnaît seulement les demandes courantes. Ajoutez OPENROUTER_API_KEY dans le fichier .env, puis relancez le service IA.',
  LLM_FAILED: 'Le modèle de langage n’a pas répondu : cette réponse vient de règles simples.',
};
