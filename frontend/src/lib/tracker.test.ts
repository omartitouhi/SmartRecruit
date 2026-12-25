import { describe, expect, it } from 'vitest';
import type { TrackedSummary } from '../api/tracker';
import { byDate, isWebAddress, localDay, monthWeeks, toLocalInput, trackedEntries } from './tracker';

const offer = (more: Partial<TrackedSummary>) => ({ id: 't', title: 'Dev', company: 'ACME', status: 'TO_APPLY', deadline: null, events: [], ...more }) as TrackedSummary;

describe('tracker calendar', () => {
  it('fills whole weeks, Monday first', () => {
    const weeks = monthWeeks(2027, 1); // 1 February 2027 is a Monday.
    expect(weeks).toHaveLength(4);
    expect([localDay(weeks[0][0]), localDay(weeks[3][6])]).toEqual(['2027-02-01', '2027-02-28']);
    const august = monthWeeks(2027, 7); // 1 August 2027 is a Sunday.
    expect(august).toHaveLength(6);
    expect([localDay(august[0][0]), localDay(august[0][6])]).toEqual(['2027-07-26', '2027-08-01']);
  });

  it('shows the deadline only while the application is not sent, before the hours of the day', () => {
    const startsAt = new Date(2027, 1, 3, 9, 5).toISOString();
    const event = { id: 'e', type: 'INTERVIEW' as const, title: 'RH', startsAt, durationMinutes: 30, location: null, remindBefore: null };
    const entries = trackedEntries([offer({ deadline: '2027-02-03', events: [event] })]).sort(byDate);
    expect(entries.map((e) => [e.kind, e.day, e.about])).toEqual([['DEADLINE', '2027-02-03', 'Dev · ACME'], ['INTERVIEW', '2027-02-03', 'Dev · ACME']]);
    expect(trackedEntries([offer({ status: 'APPLIED', deadline: '2027-02-03' })])).toEqual([]);
    expect(toLocalInput(startsAt)).toBe('2027-02-03T09:05');
  });

  it('shows the last day to answer an offer', () => {
    const receivedOffer = { answerBy: '2027-02-05' } as TrackedSummary['receivedOffer'];
    expect(trackedEntries([offer({ status: 'OFFER', receivedOffer })]).map((e) => [e.title, e.day])).toEqual([['Dernier jour pour répondre', '2027-02-05']]);
    expect(trackedEntries([offer({ status: 'ACCEPTED', receivedOffer })])).toEqual([]);
  });

  it('accepts web addresses only', () => {
    expect(['https://a.tn/x', 'HTTP://a.tn', 'javascript:alert(1)', 'a.tn', 'https://a b'].map(isWebAddress)).toEqual([true, true, false, false, false]);
  });
});
