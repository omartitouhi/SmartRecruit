import type { Presence, VideoAnswerFeedback } from '../api/coaching';

/** Une question posée pendant la simulation, relances comprises, et ce que le candidat a répondu. */
export interface Exchange {
  answer: string;
  /** Durée parlée ; null pour une réponse écrite. */
  seconds: number | null;
  feedback: VideoAnswerFeedback;
}

export const MAX_FOLLOW_UPS = 3;

/** Moyenne des réponses, passées comprises (0) : une relance compte autant qu'une question. */
export const overallScore = (exchanges: Exchange[]) =>
  exchanges.length ? Math.round(exchanges.reduce((sum, e) => sum + e.feedback.score, 0) / exchanges.length) : 0;

const ADVICE: [(p: Presence) => boolean, string][] = [
  [(p) => !p.faceVisible, 'Votre visage n’était pas bien visible : placez-vous face à la caméra.'],
  [(p) => p.faceVisible && !p.centered, 'Centrez votre visage dans l’image, les yeux au tiers supérieur.'],
  [(p) => p.faceVisible && !p.lookingAtCamera, 'Regardez la caméra plutôt que l’écran quand vous répondez.'],
  [(p) => p.lighting === 'DARK', 'L’image est sombre : placez une lumière devant vous.'],
  [(p) => p.lighting === 'BACKLIT', 'La lumière vient de derrière vous : installez-vous face à la fenêtre.'],
  [(p) => !p.tidyBackground, 'Choisissez un arrière-plan neutre et rangé.'],
];

/**
 * Conseils de cadrage vus sur plus de la moitié des images : sur une seule, le modèle peut se tromper ou le candidat
 * bouger. null tant qu'aucune image n'a été analysée ; vide quand tout va bien.
 */
export function framingAdvice(exchanges: Exchange[]): string[] | null {
  const seen = exchanges.flatMap((e) => (e.feedback.presence ? [e.feedback.presence] : []));
  if (!seen.length) return null;
  return ADVICE.filter(([wrong]) => seen.filter(wrong).length * 2 > seen.length).map(([, text]) => text);
}

const MIN_SPOKEN_SECONDS = 20;

/** Débit de parole en mots par minute sur toutes les réponses orales ; null si trop court pour être mesuré. */
export function speakingPace(exchanges: Exchange[]): { wordsPerMinute: number; advice: string } | null {
  const spoken = exchanges.filter((e) => e.seconds !== null && e.answer.trim());
  const seconds = spoken.reduce((sum, e) => sum + e.seconds!, 0);
  if (seconds < MIN_SPOKEN_SECONDS) return null;
  const words = spoken.reduce((sum, e) => sum + e.answer.trim().split(/\s+/).length, 0);
  const wordsPerMinute = Math.round((words * 60) / seconds);
  const advice =
    wordsPerMinute > 190
      ? 'Vous parlez vite : marquez une pause entre deux idées.'
      : wordsPerMinute < 90
        ? 'Beaucoup de silences : préparez deux ou trois exemples pour répondre avec plus d’élan.'
        : 'Votre débit est facile à suivre.';
  return { wordsPerMinute, advice };
}
