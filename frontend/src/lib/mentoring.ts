import type { MentoringKind, MentoringSlot } from '../api/mentoring';

export const MENTORING_KIND_LABEL: Record<MentoringKind, string> = {
  ADVICE: 'Séance de conseil',
  MOCK_INTERVIEW: 'Entretien blanc',
};

/** La salle ouvre un quart d'heure avant, comme celle d'un entretien. */
const OPENS_BEFORE_MS = 15 * 60_000;

/** Séance à venir, en cours (salle ouverte) ou terminée. */
export function sessionMoment(session: MentoringSlot & { closesAt: string }, now = Date.now()): 'COMING' | 'OPEN' | 'OVER' {
  const start = Date.parse(session.startsAt);
  if (now < start - OPENS_BEFORE_MS) return 'COMING';
  return now < Date.parse(session.closesAt) ? 'OPEN' : 'OVER';
}

/** Débuts des créneaux qui tiennent entre deux heures d'un même jour, à l'heure locale. */
export function slotStarts(day: string, from: string, to: string, minutes: number): string[] {
  const end = Date.parse(`${day}T${to}`);
  const starts: string[] = [];
  for (let at = Date.parse(`${day}T${from}`); at + minutes * 60_000 <= end; at += minutes * 60_000) starts.push(new Date(at).toISOString());
  return starts;
}

/** Créneaux regroupés par jour, dans l'ordre reçu. */
export function byDay<T extends MentoringSlot>(slots: T[]): [string, T[]][] {
  const days = new Map<string, T[]>();
  for (const slot of slots) {
    const day = new Date(slot.startsAt).toDateString();
    days.set(day, [...(days.get(day) ?? []), slot]);
  }
  return [...days.values()].map((list) => [list[0].startsAt, list]);
}
