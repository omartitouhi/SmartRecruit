import { expect, it } from 'vitest';
import { mockHttp, sentBody } from '../test/http';
import { httpTrackerApi as tracker, type TrackedEventInput } from './tracker';

it('calls the tracker of application-service and the offer reader of ai-service', async () => {
  const calls = mockHttp();
  const event: TrackedEventInput = { type: 'OTHER', title: 'Salon', startsAt: '2027-01-05T09:00:00Z', durationMinutes: 30, location: null, remindBefore: null };
  await tracker.read({ url: 'https://jobs.example.com/1' });
  await tracker.list();
  await tracker.get('t');
  await tracker.move('t', 'APPLIED');
  await tracker.remove('t');
  await tracker.addNote('t', 'Bonjour');
  await tracker.editNote('t', 'n', 'Bonsoir');
  await tracker.deleteNote('t', 'n');
  await tracker.addEvent('t', event);
  await tracker.editEvent('t', 'e', event);
  await tracker.deleteEvent('t', 'e');
  await tracker.match('t');
  await tracker.draftLetter('t');
  await tracker.saveLetter('t', 'Madame');
  expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
    'post /ai/external-jobs/read', 'get /applications/tracked', 'get /applications/tracked/t', 'patch /applications/tracked/t/status',
    'delete /applications/tracked/t', 'post /applications/tracked/t/notes', 'put /applications/tracked/t/notes/n',
    'delete /applications/tracked/t/notes/n', 'post /applications/tracked/t/events', 'put /applications/tracked/t/events/e',
    'delete /applications/tracked/t/events/e', 'post /ai/external-jobs/t/match', 'post /ai/external-jobs/t/cover-letter',
    'put /applications/tracked/t/cover-letter',
  ]);
  expect(sentBody(calls[3])).toEqual({ status: 'APPLIED' });
  expect(sentBody(calls[5])).toEqual({ text: 'Bonjour' });
  expect(sentBody(calls[8])).toEqual(event);
});
