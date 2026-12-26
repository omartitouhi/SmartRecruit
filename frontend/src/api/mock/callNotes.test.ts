import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, resetDb, statusOf } from '../../test/mockDb';
import { buildPersonalDataArchive } from './personalData';
import { forgetCallNotes, mockCallNotesApi as api } from './callNotes';
import { db } from './store';

beforeEach(resetDb);
const ofYassine = () => db.callNotes![0].applicationId;

describe('AI notes of an interview, in the demo', () => {
  it('shows the notes already taken to the company, and only to it', async () => {
    loginAs(EMAIL.recruiter);
    const notes = await api.ofApplication(ofYassine());
    expect(notes).toMatchObject({ current: true, draftPending: false, status: 'AGREED' });
    // Every quote is found word for word in the passage it comes from.
    const quotes = [...notes.draft!.points.map((p) => p.quote), ...notes.draft!.criteria.flatMap((c) => c.evidence), ...notes.draft!.asked];
    for (const quote of quotes) expect(notes.passages.find((p) => p.id === quote.passage)?.text).toContain(quote.text);
    expect(await api.state(ofYassine())).toMatchObject({ available: false, rounds: [1] });
    await api.prepareDraft(ofYassine());
    expect(await api.stop(ofYassine())).toMatchObject({ status: 'STOPPED' });
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(api.ofApplication(ofYassine()))).toBe(403);
    loginAs(EMAIL.candidate);
    expect(await statusOf(api.state(ofYassine()))).toBe(403);
  });

  it('takes no new notes: nothing is transcribed', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(api.request(ofYassine()))).toBe(503);
    expect(await statusOf(api.addPassage('a', 'b', 0, new Blob()))).toBe(503);
  });

  it('lets the candidate read, stop, resume, export and erase', async () => {
    const { id } = loginAs(EMAIL.candidate);
    const [mine] = await api.mine();
    expect(mine.points.length).toBeGreaterThan(0);
    expect(mine).not.toHaveProperty('draft');
    expect((await api.stop(mine.applicationId)).status).toBe('REFUSED');
    expect((await api.answer(mine.applicationId, true)).status).toBe('AGREED');
    expect((await api.answer(mine.applicationId, false)).status).toBe('REFUSED');
    expect(buildPersonalDataArchive(id, null).interviewNotes).toHaveLength(1);
    await api.erase(mine.applicationId, 1);
    expect((await api.mine())[0]).toMatchObject({ status: 'ERASED', passages: [], points: [] });
    forgetCallNotes(id);
    expect(await api.mine()).toEqual([]);
    expect(await statusOf(api.erase(mine.applicationId, 1))).toBe(404);
  });
});
