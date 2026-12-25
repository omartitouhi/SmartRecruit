import type { TrackedStatus, TrackedSummary } from '../api/tracker';
import { localDay } from './tracker';

export interface SearchStats {
  sent: number;
  replied: number;
  interviews: number;
  offers: number;
  /** Jours entre l'envoi et la première réponse, en moyenne ; null sans réponse datée. */
  replyDays: number | null;
  /** Site le plus utilisé d'abord ; '' : site non précisé. */
  sources: { name: string; sent: number; replied: number; interviews: number }[];
  /** Candidatures par semaine, de la plus ancienne à la plus récente. */
  weeks: { monday: string; sent: number }[];
}

const REPLIES: TrackedStatus[] = ['INTERVIEW', 'OFFER', 'ACCEPTED', 'REJECTED'];
const DAY = 86_400_000;
/** Un statut remplacé aussi vite était une erreur de manipulation. */
const MISTAKE = 5 * 60_000;
export const WEEKS = 8;

const reached = ({ statusHistory }: TrackedSummary) =>
  statusHistory.filter(({ changedAt }, i) => i === statusHistory.length - 1 || Date.parse(statusHistory[i + 1].changedAt) - Date.parse(changedAt) > MISTAKE);

function mondayOf(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
}

/** FE-TRACK-08 : ce que disent les candidatures envoyées. Une candidature refusée a reçu une réponse. */
export function searchStats(items: TrackedSummary[], today = new Date()): SearchStats {
  const sent = items
    .map((item) => {
      const steps = reached(item);
      const reply = steps.find((s) => REPLIES.includes(s.status));
      const days = reply && item.appliedOn ? (Date.parse(localDay(new Date(reply.changedAt))) - Date.parse(item.appliedOn)) / DAY : -1;
      return {
        item, days, replied: Boolean(reply),
        applied: Boolean(reply || item.appliedOn || steps.some((s) => s.status === 'APPLIED')),
        interview: steps.some((s) => s.status === 'INTERVIEW'),
        offer: steps.some((s) => s.status === 'OFFER' || s.status === 'ACCEPTED'),
      };
    })
    .filter((a) => a.applied);
  const delays = sent.filter((a) => a.replied && a.days >= 0).map((a) => a.days);

  const sources = new Map<string, SearchStats['sources'][number]>();
  for (const { item, replied, interview } of sent) {
    const name = item.source ?? '';
    const source = sources.get(name) ?? { name, sent: 0, replied: 0, interviews: 0 };
    sources.set(name, { name, sent: source.sent + 1, replied: source.replied + Number(replied), interviews: source.interviews + Number(interview) });
  }

  const thisWeek = mondayOf(today);
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const monday = new Date(thisWeek.getFullYear(), thisWeek.getMonth(), thisWeek.getDate() - 7 * (WEEKS - 1 - i));
    const next = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
    const [from, to] = [localDay(monday), localDay(next)];
    return { monday: from, sent: sent.filter(({ item }) => item.appliedOn && item.appliedOn >= from && item.appliedOn < to).length };
  });

  return {
    sent: sent.length,
    replied: sent.filter((a) => a.replied).length,
    interviews: sent.filter((a) => a.interview).length,
    offers: sent.filter((a) => a.offer).length,
    replyDays: delays.length ? Math.round(delays.reduce((sum, d) => sum + d, 0) / delays.length) : null,
    sources: [...sources.values()].sort((a, b) => b.sent - a.sent || a.name.localeCompare(b.name)),
    weeks,
  };
}
