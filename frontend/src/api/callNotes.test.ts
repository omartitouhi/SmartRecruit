import { expect, it } from 'vitest';
import { mockHttp } from '../test/http';
import { httpCallNotesApi as api } from './callNotes';

it('calls the notes endpoints of the contract', async () => {
  const calls = mockHttp(() => ({ data: [] }));
  await api.state('a');
  await api.request('a');
  await api.answer('a', false);
  await api.stop('a');
  await api.addPassage('a', 'p', 3, new Blob(['x'], { type: 'audio/wav' }));
  await api.ofApplication('a', 2);
  await api.prepareDraft('a', 2);
  await api.mine();
  await api.erase('a', 2);
  expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
    'get /applications/a/interview/notes/state',
    'post /applications/a/interview/notes/request',
    'put /applications/a/interview/notes/consent',
    'post /applications/a/interview/notes/stop',
    'put /applications/a/interview/notes/passages/p',
    'get /applications/a/interview/notes',
    'post /applications/a/interview/notes/draft',
    'get /applications/interview-notes/me',
    'delete /applications/a/interview/notes/2',
  ]);
});
