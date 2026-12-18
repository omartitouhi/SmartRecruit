import { describe, expect, it } from 'vitest';
import { buildInterviewIcs, foldLine, icsDate, icsFilename, icsText } from './ics';

const STAMP = new Date('2026-12-01T08:00:00Z');

describe('BE-INT-02 iCalendar built in the browser (mock mode)', () => {
  it('writes one UTC event with CRLF line endings, a link as URL and the job title as summary', () => {
    const ics = buildInterviewIcs({
      applicationId: 'app-1',
      startsAt: '2027-03-04T09:30:00Z',
      durationMinutes: 45,
      mode: 'VIDEO',
      location: 'https://meet.demo.tn/x',
      jobTitle: 'Data, Engineer',
      stampedAt: STAMP,
    });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('UID:interview-app-1@smartrecruit\r\n');
    expect(ics).toContain('DTSTAMP:20261201T080000Z\r\n');
    expect(ics).toContain('DTSTART:20270304T093000Z\r\nDTEND:20270304T101500Z\r\n');
    expect(ics).toContain('SUMMARY:Entretien – Data\\, Engineer\r\n');
    expect(ics).toContain('URL:https://meet.demo.tn/x\r\n');
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('uses an address as LOCATION, a generic summary without title, and nothing for an empty place', () => {
    const onSite = buildInterviewIcs({
      applicationId: 'a',
      startsAt: '2027-03-04T09:30:00Z',
      durationMinutes: 60,
      mode: 'ON_SITE',
      location: '12 rue; Tunis',
      jobTitle: null,
    });
    expect(onSite).toContain('SUMMARY:Entretien SmartRecruit\r\n');
    expect(onSite).toContain('LOCATION:12 rue\\; Tunis\r\n');
    expect(onSite).not.toContain('URL:');
    const phone = buildInterviewIcs({ applicationId: 'a', startsAt: '2027-03-04T09:30:00Z', durationMinutes: 30, mode: 'PHONE', location: ' ', jobTitle: 'X' });
    expect(phone).not.toContain('LOCATION');
    expect(icsFilename('a')).toBe('entretien-a.ics');
  });

  it('escapes text, folds long lines at 75 octets without splitting characters', () => {
    expect(icsText('a\\b;c,d\r\ne\u0007')).toBe('a\\\\b\\;c\\,d\\ne');
    const line = `SUMMARY:${'é'.repeat(80)}`;
    const folded = foldLine(line);
    expect(folded.replace(/\r\n /g, '')).toBe(line);
    for (const part of folded.split('\r\n')) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(icsDate(new Date('2027-01-02T03:04:05.678Z'))).toBe('20270102T030405Z');
  });
});
