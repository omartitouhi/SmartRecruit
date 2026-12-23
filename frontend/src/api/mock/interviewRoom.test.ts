import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './store';
import { mockInterviewRoomApi as api } from './interviewRoom';
import { EMAIL, loginAs, resetDb, statusOf } from '../../test/mockDb';
import { mockHttp, sentBody } from '../../test/http';
import { httpInterviewRoomApi } from '../interviewRoom';
import { httpCoachingApi } from '../coaching';

const media = { micOn: true, camOn: true, sharing: false };

describe('interview room of the demo mode', () => {
  beforeEach(resetDb);

  it('opens 15 minutes early, for the candidate and the company only', async () => {
    const account = loginAs(EMAIL.skander);
    const application = db.applications.find((a) => a.candidateId === account.id && a.interview)!;
    expect(await statusOf(api.info(application.id))).toBe(409); // on site
    Object.assign(application.interview!, { mode: 'VIDEO', location: null, scheduledAt: new Date(Date.now() + 60 * 60_000).toISOString() });
    expect((await api.info(application.id)).open).toBe(false);
    expect(await statusOf(api.join(application.id, media))).toBe(409);
    application.interview!.scheduledAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const { peerId } = await api.join(application.id, media);
    await api.chat(application.id, peerId, ' Bonjour ');
    const first = await api.sync(application.id, peerId, { media, received: [], chatCount: 0 });
    expect(first.participants).toMatchObject([{ me: true, candidate: true }]);
    expect(first.chat).toMatchObject([{ content: 'Bonjour' }]);
    expect((await api.sync(application.id, peerId, { media, received: [], chatCount: 1 })).chat).toBeNull();
    await api.signal(application.id, peerId, 'x', '{}');
    await api.leave(application.id, peerId);
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(api.info(application.id))).toBe(403);
  });
});

describe('real endpoints', () => {
  it('follow the contract', async () => {
    const calls = mockHttp();
    const base = '/applications/app/interview/room';
    await httpInterviewRoomApi.info('app');
    await httpInterviewRoomApi.join('app', media);
    await httpInterviewRoomApi.sync('app', 'me', { media, received: [1], chatCount: 2 });
    await httpInterviewRoomApi.signal('app', 'me', 'you', '{}');
    await httpInterviewRoomApi.chat('app', 'me', 'Salut');
    await httpInterviewRoomApi.leave('app', 'me');
    const video = '/ai/interview/practice/video';
    await httpCoachingApi.videoStatus();
    await httpCoachingApi.transcribe(new Blob(['x']));
    await httpCoachingApi.videoAnswer('job', { question: 'Q', skills: [], answer: 'R', frame: null, followUpAllowed: true });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `get ${base}`, `post ${base}/peers`, `post ${base}/peers/me/sync`, `post ${base}/peers/me/signals`, `post ${base}/peers/me/chat`,
      `delete ${base}/peers/me`, `get ${video}/status`, `post ${video}/transcribe`, `post ${video}/answer`,
    ]);
    expect(sentBody(calls[3])).toEqual({ to: 'you', data: '{}' });
    expect(calls[7].headers['Content-Type']).toBe('audio/wav');
  });
});
