import type { MessageKind, ReceivedOffer, SentDocumentType, Tracked, TrackedEventType, TrackedInput, TrackedOffer, TrackedStatus, TrackedSummary } from '../api/tracker';
import { type Tone } from './format';

/** Statuts d'une candidature faite ailleurs, dans l'ordre d'une recherche d'emploi. */
export const TRACKED_STATUS: Record<TrackedStatus, { label: string; tone: Tone }> = {
  TO_APPLY: { label: 'À postuler', tone: 'grey' },
  APPLIED: { label: 'Postulé', tone: 'blue' },
  INTERVIEW: { label: 'Entretien', tone: 'yellow' },
  OFFER: { label: 'Offre reçue', tone: 'green' },
  ACCEPTED: { label: 'Acceptée', tone: 'green' },
  REJECTED: { label: 'Refusée', tone: 'red' },
  WITHDRAWN: { label: 'Abandonnée', tone: 'grey' },
};

export const TRACKED_STATUSES = Object.keys(TRACKED_STATUS) as TrackedStatus[];
export const STATUS_OPTIONS = TRACKED_STATUSES.map((value) => ({ value, label: TRACKED_STATUS[value].label }));

/** Colonnes du tableau : les candidatures terminées partagent la dernière. */
export const BOARD: { id: string; label: string; statuses: TrackedStatus[] }[] = [
  ...(['TO_APPLY', 'APPLIED', 'INTERVIEW', 'OFFER'] as const).map((s) => ({ id: s, label: TRACKED_STATUS[s].label, statuses: [s] })),
  { id: 'DONE', label: 'Terminées', statuses: ['ACCEPTED', 'REJECTED', 'WITHDRAWN'] },
];

export const isOver = (status: TrackedStatus) => BOARD.at(-1)!.statuses.includes(status);

export const EVENT_TYPE: Record<TrackedEventType, { label: string; title: string; remindBefore: number }> = {
  INTERVIEW: { label: 'Entretien', title: 'Entretien', remindBefore: 1440 },
  FOLLOW_UP: { label: 'Relance', title: 'Relancer le recruteur', remindBefore: 0 },
  OTHER: { label: 'Autre date', title: '', remindBefore: 1440 },
};

/** Rappels proposés, en minutes avant le début ; '' : aucun. */
export const REMINDERS = [
  { value: '', label: 'Ne pas me prévenir' },
  { value: '0', label: 'À l’heure prévue' },
  { value: '60', label: '1 heure avant' },
  { value: '1440', label: 'La veille' },
  { value: '2880', label: '2 jours avant' },
];

/** Élément du calendrier : une date du candidat, une date limite, ou un entretien confirmé sur la plateforme. */
export interface CalendarEntry {
  key: string;
  kind: TrackedEventType | 'DEADLINE' | 'PLATFORM';
  /** `YYYY-MM-DD`, jour local. */
  day: string;
  /** null : toute la journée. */
  startsAt: string | null;
  title: string;
  /** Offre et entreprise. */
  about: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Jour local d'un instant, `YYYY-MM-DD`. */
export function localDay(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Valeur d'un champ `datetime-local`. */
export const toLocalInput = (iso: string) => {
  const date = new Date(iso);
  return `${localDay(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const aboutOf = (t: Pick<TrackedSummary, 'title' | 'company'>) => [t.title, t.company].filter(Boolean).join(' · ');

export function trackedEntries(tracked: TrackedSummary[]): CalendarEntry[] {
  return tracked.flatMap((t) => {
    const to = `/candidate/tracker/${t.id}`;
    const entries: CalendarEntry[] = t.events.map((e) => ({
      key: e.id, kind: e.type, day: localDay(new Date(e.startsAt)), startsAt: e.startsAt, title: e.title, about: aboutOf(t), to,
    }));
    // Once sent, the last day to apply no longer matters.
    if (t.deadline && t.status === 'TO_APPLY') {
      entries.push({ key: `deadline-${t.id}`, kind: 'DEADLINE', day: t.deadline, startsAt: null, title: 'Dernier jour pour postuler', about: aboutOf(t), to });
    }
    if (t.receivedOffer?.answerBy && t.status === 'OFFER') {
      entries.push({ key: `answer-${t.id}`, kind: 'DEADLINE', day: t.receivedOffer.answerBy, startsAt: null, title: 'Dernier jour pour répondre', about: aboutOf(t), to });
    }
    return entries;
  });
}

/** Toute la journée d'abord, puis par heure. */
export const byDate = (a: CalendarEntry, b: CalendarEntry) =>
  a.day.localeCompare(b.day) || (a.startsAt ?? '').localeCompare(b.startsAt ?? '') || a.title.localeCompare(b.title);

/** Semaines du mois, du lundi au dimanche, avec les jours voisins qui les complètent. */
export function monthWeeks(year: number, month: number): Date[][] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  return Array.from({ length: Math.ceil((lead + days) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_day, i) => new Date(year, month, 1 - lead + week * 7 + i)));
}

export const DOCUMENT_TYPE: Record<SentDocumentType, string> = { CV: 'CV', COVER_LETTER: 'Lettre de motivation', OTHER: 'Autre document' };

export const MESSAGE_KIND: Record<MessageKind, string> = {
  FOLLOW_UP: 'Relancer le recruteur',
  THANK_YOU: 'Remercier après un entretien',
  NEGOTIATE: 'Négocier l’offre reçue',
  ACCEPT: 'Accepter l’offre reçue',
  DECLINE: 'Refuser l’offre reçue',
};

/** Salaire et prime d'une année ; null sans salaire noté. */
export const yearlyPay = (offer: ReceivedOffer) => (offer.monthlySalary === null ? null : offer.monthlySalary * 12 + (offer.yearlyBonus ?? 0));

/** Minutes de trajet par semaine de cinq jours ; null si le trajet ou le télétravail ne sont pas notés. */
export const weeklyCommute = ({ commuteMinutes, remoteDays }: ReceivedOffer) =>
  commuteMinutes === null || remoteDays === null ? null : commuteMinutes * 2 * Math.max(0, 5 - remoteDays);

export const EMPTY_OFFER: TrackedOffer = {
  title: null, company: null, location: null, contractType: null, workMode: null, salary: null, source: null, url: null, description: null,
  skills: [], deadline: null,
};

export const inputOf = (t: Tracked): TrackedInput => ({
  title: t.title, company: t.company, location: t.location, contractType: t.contractType, workMode: t.workMode, salary: t.salary, source: t.source,
  url: t.url, description: t.description, skills: t.skills, deadline: t.deadline, appliedOn: t.appliedOn,
});

export const isWebAddress = (value: string) => /^https?:\/\/[^\s<>"]+$/i.test(value);
