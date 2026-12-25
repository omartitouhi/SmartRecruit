import type { InterviewMode } from '../types';

/**
 * iCalendar (RFC 5545) d'un entretien confirmé, identique à celui d'application-service (BE-INT-02) : sert au mode
 * démo, où le fichier est produit dans le navigateur. Heures en UTC, textes échappés, lignes repliées à 75 octets, CRLF.
 */
export interface IcsEvent {
  applicationId: string;
  startsAt: string;
  durationMinutes: number;
  mode: InterviewMode | null;
  location: string | null;
  jobTitle: string | null;
  stampedAt?: Date;
}

const CRLF = '\r\n';
const MAX_OCTETS = 75;
const MODE_TEXT: Record<InterviewMode, string> = { VIDEO: 'en visio', ON_SITE: 'sur site', PHONE: 'par téléphone' };

/** 2027-03-04T09:30:00.000Z → 20270304T093000Z */
export function icsDate(date: Date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** RFC 5545 §3.3.11 : antislash, point-virgule et virgule échappés, retours à la ligne en `\n`, autres contrôles retirés. */
export function icsText(value: string) {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '');
}

/** RFC 5545 §3.1 : au-delà de 75 octets UTF-8, la ligne continue après CRLF et une espace, sans couper un caractère. */
export function foldLine(line: string) {
  const encoder = new TextEncoder();
  let out = '';
  let octets = 0;
  let limit = MAX_OCTETS;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (octets + size > limit) {
      out += `${CRLF} `;
      octets = 0;
      limit = MAX_OCTETS - 1;
    }
    out += char;
    octets += size;
  }
  return out;
}

const isWebLink = (value: string) => /^https?:\/\/\S+$/i.test(value);

/** Un événement quelconque ; un lieu qui est un lien devient aussi l'adresse de l'événement. */
export function buildIcs(event: { uid: string; startsAt: string; durationMinutes: number; summary: string; description: string; location: string | null; stampedAt?: Date }) {
  const start = new Date(event.startsAt);
  const end = new Date(start.getTime() + event.durationMinutes * 60_000);
  const location = event.location?.trim() || null;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SmartRecruit//Entretiens//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.uid}@smartrecruit`,
    `DTSTAMP:${icsDate(event.stampedAt ?? new Date())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(event.summary)}`,
    `DESCRIPTION:${icsText(event.description)}`,
    ...(location ? [...(isWebLink(location) ? [`URL:${location}`] : []), `LOCATION:${icsText(location)}`] : []),
    'STATUS:CONFIRMED',
    'TRANSP:OPAQUE',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map((line) => foldLine(line) + CRLF).join('');
}

export function buildInterviewIcs(event: IcsEvent) {
  const title = event.jobTitle?.trim();
  const location = event.location?.trim() || null;
  let description = `Entretien ${event.mode ? MODE_TEXT[event.mode] : ''}`;
  if (title) description += ` pour l'offre « ${title} »`;
  description += '.';
  if (location !== null && isWebLink(location)) description += `\nLien : ${location}`;
  return buildIcs({ ...event, uid: `interview-${event.applicationId}`, summary: title ? `Entretien – ${title}` : 'Entretien SmartRecruit', description, location });
}

/** Nom du fichier proposé au téléchargement, le même que l'en-tête Content-Disposition du backend. */
export const icsFilename = (applicationId: string) => `entretien-${applicationId}.ics`;
