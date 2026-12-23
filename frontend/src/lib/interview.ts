import type { Interview, InterviewMode, InterviewProposalRequest, InterviewRequest, InterviewStatus, InterviewType } from '../types';

export const INTERVIEW_DEFAULT_MINUTES = 60;
export const INTERVIEW_MIN_MINUTES = 15;
export const INTERVIEW_MAX_MINUTES = 480;
export const INTERVIEW_LOCATION_MAX = 500;
export const INTERVIEW_MAX_SLOTS = 5;
export const STATUS_MESSAGE_MAX = 2000;

/**
 * Règles d'un entretien planifié directement (API_CONTRACTS.md §7.3, EXT-APP-02 — l'interface propose désormais des
 * créneaux, voir `validateProposal`) : date dans le futur, durée 15..480 min, mode obligatoire,
 * lieu ou lien de 500 caractères au plus. Renvoie les erreurs par champ, vide si l'entretien est valide.
 */
export function validateInterview(request: Partial<InterviewRequest>, now: Date = new Date()): Record<string, string> {
  const errors: Record<string, string> = {};
  const at = request.scheduledAt ? new Date(request.scheduledAt) : null;
  if (!at || Number.isNaN(at.getTime())) errors.scheduledAt = 'Indiquez la date et l’heure de l’entretien.';
  else if (at.getTime() <= now.getTime()) errors.scheduledAt = 'L’entretien doit avoir lieu dans le futur.';
  const minutes = request.durationMinutes ?? INTERVIEW_DEFAULT_MINUTES;
  if (!Number.isInteger(minutes) || minutes < INTERVIEW_MIN_MINUTES || minutes > INTERVIEW_MAX_MINUTES) {
    errors.durationMinutes = `Entre ${INTERVIEW_MIN_MINUTES} et ${INTERVIEW_MAX_MINUTES} minutes.`;
  }
  if (!request.mode) errors.mode = 'Choisissez le format de l’entretien.';
  if (request.location && request.location.length > INTERVIEW_LOCATION_MAX) {
    errors.location = `${INTERVIEW_LOCATION_MAX} caractères maximum.`;
  }
  return errors;
}

/** Valeur d'un `<input type="datetime-local">` (heure locale) → ISO 8601 UTC ; '' si vide ou invalide. */
export function localInputToIso(value: string) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

/** ISO 8601 → valeur d'un `<input type="datetime-local">` en heure locale (`YYYY-MM-DDTHH:mm`). */
export function isoToLocalInput(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Un lieu de visio est un lien cliquable ; une adresse reste du texte. */
export const isLink = (location: string | null | undefined) => Boolean(location && /^https?:\/\//i.test(location.trim()));

/** Visio sans lien externe : l'entretien a lieu dans la salle de SmartRecruit (BE-INT-05). */
export const heldInApp = (interview: Pick<Interview, 'mode' | 'location'>) => interview.mode === 'VIDEO' && !isLink(interview.location);

export const roomPath = (applicationId: string) => `/interviews/${applicationId}`;

/** La salle reste ouverte une heure après la fin prévue (réglage par défaut du serveur, qui décide). */
const ROOM_CLOSES_AFTER_MINUTES = 60;

/** Entretien confirmé, tenu dans l'application et pas encore terminé : on peut proposer d'entrer dans la salle. */
export function canJoinRoom(interview: Interview | null | undefined, now = Date.now()) {
  if (!interview?.scheduledAt || interviewState(interview) !== 'CONFIRMED' || !heldInApp(interview)) return false;
  return now < Date.parse(interview.scheduledAt) + (interview.durationMinutes + ROOM_CLOSES_AFTER_MINUTES) * 60_000;
}

/**
 * État affiché d'un entretien (BE-INT-01/02) : un entretien planifié avant les créneaux n'a pas de `status` mais une
 * date, il compte comme confirmé ; null quand il n'y a rien à montrer.
 */
export function interviewState(interview: Interview | null | undefined): InterviewStatus | null {
  if (!interview) return null;
  if (interview.status) return interview.status;
  return interview.scheduledAt ? 'CONFIRMED' : null;
}

/** Saisie des créneaux proposés : les heures restent locales dans les champs, converties en ISO 8601 à l'envoi. */
export interface InterviewDraft {
  slots: string[];
  duration: string;
  mode: InterviewMode;
  type: InterviewType;
  location: string;
}

/** Valeur locale du lendemain (ou de `days` jours) à 10 h, pour pré-remplir un créneau. */
function dayAtTen(now: Date, days: number) {
  return isoToLocalInput(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 10, 0).toISOString());
}

/**
 * Brouillon vide (un créneau demain à 10 h) ou repris d'un entretien pour re-proposer : ses créneaux proposés, sinon
 * sa date confirmée ; format, durée et lieu sont conservés.
 */
export function interviewDraft(current?: Interview | null, now: Date = new Date()): InterviewDraft {
  if (current) {
    const starts = current.slots?.length ? current.slots.map((s) => s.startsAt) : current.scheduledAt ? [current.scheduledAt] : [];
    return {
      slots: starts.length ? starts.map(isoToLocalInput) : [dayAtTen(now, 1)],
      duration: String(current.durationMinutes),
      mode: current.mode,
      type: current.type ?? 'HR',
      location: current.location ?? '',
    };
  }
  return { slots: [dayAtTen(now, 1)], duration: String(INTERVIEW_DEFAULT_MINUTES), mode: 'VIDEO', type: 'HR', location: '' };
}

/** Créneau suivant à ajouter au brouillon : le jour d'après le dernier, même heure. */
export function nextSlot(draft: InterviewDraft, now: Date = new Date()) {
  const last = draft.slots[draft.slots.length - 1];
  const at = last ? new Date(last) : null;
  if (!at || Number.isNaN(at.getTime())) return dayAtTen(now, 1);
  return isoToLocalInput(new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1, at.getHours(), at.getMinutes()).toISOString());
}

export function draftToRequest(draft: InterviewDraft): InterviewProposalRequest {
  return {
    slots: draft.slots.map(localInputToIso),
    durationMinutes: Number(draft.duration),
    mode: draft.mode,
    type: draft.type,
    // En visio, l'entretien a lieu dans SmartRecruit : pas de lien à fournir.
    location: draft.mode === 'VIDEO' ? null : draft.location.trim() || null,
  };
}

/**
 * Règles d'une proposition (API_CONTRACTS.md §7.3, BE-INT-01) : 1 à 5 créneaux futurs et distincts, durée 15..480 min,
 * mode obligatoire, lieu ou lien de 500 caractères au plus. Les erreurs de créneau sont sous `slots` (global) et `slots.i`.
 */
export function validateProposal(request: Partial<InterviewProposalRequest>, now: Date = new Date()): Record<string, string> {
  const errors: Record<string, string> = {};
  const slots = request.slots ?? [];
  if (slots.length < 1 || slots.length > INTERVIEW_MAX_SLOTS) errors.slots = `Proposez entre 1 et ${INTERVIEW_MAX_SLOTS} créneaux.`;
  const seen = new Set<number>();
  slots.forEach((iso, i) => {
    const at = iso ? new Date(iso) : null;
    if (!at || Number.isNaN(at.getTime())) errors[`slots.${i}`] = 'Indiquez la date et l’heure.';
    else if (at.getTime() <= now.getTime()) errors[`slots.${i}`] = 'Le créneau doit être dans le futur.';
    else if (seen.has(at.getTime())) errors[`slots.${i}`] = 'Ce créneau est déjà proposé.';
    else seen.add(at.getTime());
  });
  const minutes = request.durationMinutes ?? INTERVIEW_DEFAULT_MINUTES;
  if (!Number.isInteger(minutes) || minutes < INTERVIEW_MIN_MINUTES || minutes > INTERVIEW_MAX_MINUTES) {
    errors.durationMinutes = `Entre ${INTERVIEW_MIN_MINUTES} et ${INTERVIEW_MAX_MINUTES} minutes.`;
  }
  if (!request.mode) errors.mode = 'Choisissez le format de l’entretien.';
  if (request.location && request.location.length > INTERVIEW_LOCATION_MAX) {
    errors.location = `${INTERVIEW_LOCATION_MAX} caractères maximum.`;
  }
  return errors;
}

/** Erreurs par champ du brouillon (mêmes règles que l'API). */
export function draftErrors(draft: InterviewDraft, now?: Date) {
  return validateProposal(draftToRequest(draft), now);
}
