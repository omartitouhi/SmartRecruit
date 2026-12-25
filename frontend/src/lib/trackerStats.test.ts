import { describe, expect, it } from 'vitest';
import type { TrackedStatus, TrackedSummary } from '../api/tracker';
import { searchStats } from './trackerStats';

const TODAY = new Date(2027, 0, 14); // a Thursday
const at = (day: number, minute = 0) => new Date(2027, 0, day, 10, minute).toISOString();
const item = (source: string | null, appliedOn: string | null, ...steps: [TrackedStatus, string][]) =>
  ({ source, appliedOn, statusHistory: steps.map(([status, changedAt]) => ({ status, changedAt })) }) as TrackedSummary;

describe('search statistics (FE-TRACK-08)', () => {
  it('counts replies, interviews and offers of the applications sent', () => {
    const stats = searchStats([
      item('LinkedIn', '2027-01-04', ['TO_APPLY', at(3)], ['APPLIED', at(4)], ['INTERVIEW', at(8)], ['REJECTED', at(12)]),
      item('LinkedIn', '2027-01-11', ['APPLIED', at(11)]),
      item(null, '2027-01-12', ['APPLIED', at(12)], ['REJECTED', at(14)]),
      item('Keejob', null, ['TO_APPLY', at(12)]),
    ], TODAY);
    expect(stats).toMatchObject({ sent: 3, replied: 2, interviews: 1, offers: 0, replyDays: 3 });
    expect(stats.sources).toEqual([
      { name: 'LinkedIn', sent: 2, replied: 1, interviews: 1 },
      { name: '', sent: 1, replied: 1, interviews: 0 },
    ]);
    expect(stats.weeks).toHaveLength(8);
    expect(stats.weeks.slice(-2)).toEqual([{ monday: '2027-01-04', sent: 1 }, { monday: '2027-01-11', sent: 2 }]);
  });

  it('forgets a status picked by mistake', () => {
    const stats = searchStats([item('Indeed', '2027-01-11', ['APPLIED', at(11)], ['OFFER', at(12, 0)], ['APPLIED', at(12, 2)])], TODAY);
    expect(stats).toMatchObject({ sent: 1, replied: 0, offers: 0, replyDays: null });
  });
});
