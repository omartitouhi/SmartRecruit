import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InterviewRoomApi, RoomSync } from '../api/interviewRoom';
import { FakeStream, FakeTrack } from '../test/media';
import { HttpError } from './errors';
import { MeshCall, type CallState } from './meshCall';

const connections: FakePc[] = [];

class FakePc {
  transceivers: { direction: string; receiver: { track: FakeTrack }; sender: { track: unknown; replaceTrack(t: unknown): Promise<void> } }[] = [];
  localDescription: { type: string; sdp: string } | null = null;
  remote: { type: string } | null = null;
  candidates: unknown[] = [];
  connectionState = 'new';
  restarts = 0;
  closed = false;
  ontrack: ((e: { track: FakeTrack }) => void) | null = null;
  onicecandidate: ((e: { candidate: { toJSON(): unknown } | null }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  channels: unknown[] = [];
  constructor() {
    connections.push(this);
  }
  createDataChannel(label: string, options: unknown) {
    this.channels.push({ label, options });
    return { readyState: 'connecting' };
  }
  addTransceiver(kind: string, { direction }: { direction: string }) {
    const sender = {
      track: null as unknown,
      async replaceTrack(t: unknown) {
        this.track = t;
      },
    };
    this.transceivers.push({ direction, receiver: { track: new FakeTrack(kind) }, sender });
  }
  getTransceivers() {
    return this.transceivers;
  }
  async setLocalDescription() {
    this.localDescription = { type: this.remote?.type === 'offer' ? 'answer' : 'offer', sdp: 'v=0' };
  }
  async setRemoteDescription(d: { type: string }) {
    this.remote = d;
    if (d.type === 'offer') for (const kind of ['audio', 'video']) this.addTransceiver(kind, { direction: 'recvonly' });
  }
  async addIceCandidate(c: unknown) {
    this.candidates.push(c);
  }
  restartIce() {
    this.restarts += 1;
  }
  close() {
    this.closed = true;
  }
  to(state: string) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
}

const media = { micOn: true, camOn: true, sharing: false };
const person = (peerId: string, me = false) => ({ peerId, displayName: peerId, candidate: !me, me, ...media });

describe('MeshCall (BE-INT-05)', () => {
  let reply: RoomSync;
  let state: CallState;
  let api: { [K in keyof InterviewRoomApi]: ReturnType<typeof vi.fn> };
  const sent = () => api.signal.mock.calls.map(([, , to, data]) => ({ to, ...JSON.parse(data as string) }));
  const tick = (ms = 1000) => vi.advanceTimersByTimeAsync(ms);

  function call(peerId: string) {
    api.join.mockResolvedValue({ peerId, iceServers: [] });
    return new MeshCall(api as unknown as InterviewRoomApi, 'app', media, (s) => (state = s));
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('RTCPeerConnection', FakePc);
    vi.stubGlobal('MediaStream', FakeStream);
    connections.length = 0;
    reply = { participants: [person('m', true)], signals: [], chat: null, closesAt: '2099-01-01T00:00:00Z' };
    api = {
      info: vi.fn(), join: vi.fn(), sync: vi.fn(async () => {
        const now = reply;
        // Acknowledged by the next call, as the server does.
        reply = { ...reply, signals: [] };
        return now;
      }), signal: vi.fn(async () => {}), chat: vi.fn(async () => {}), run: vi.fn(),
      leave: vi.fn(async () => {}),
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('offers to a peer with a smaller id, sends its tracks, and swaps them without a new offer', async () => {
    const mesh = call('m');
    const camera = new FakeTrack('video') as unknown as MediaStreamTrack;
    mesh.setTrack('video', camera);
    reply.participants.push(person('a'));
    await mesh.start();
    await tick(0);
    const [pc] = connections;
    // Agreed on both sides beforehand, so that it is part of this only offer.
    expect(pc.channels).toEqual([{ label: 'code', options: { negotiated: true, id: 0 } }]);
    expect(sent()).toEqual([{ to: 'a', description: { type: 'offer', sdp: 'v=0' } }]);
    expect(pc.transceivers.map((t) => t.sender.track)).toEqual([null, camera]);

    const screen = new FakeTrack('video') as unknown as MediaStreamTrack;
    mesh.setTrack('video', screen);
    expect(pc.transceivers[1].sender.track).toBe(screen);
    expect(sent()).toHaveLength(1);

    const track = new FakeTrack('video');
    pc.ontrack!({ track });
    pc.to('connected');
    expect(state.peers[0]).toMatchObject({ peerId: 'a', link: 'connected' });
    expect((state.peers[0].stream as unknown as FakeStream).tracks).toEqual([track]);

    // The network drops: the side that offered starts again.
    pc.to('failed');
    await tick(0);
    expect(pc.restarts).toBe(1);
    expect(sent()).toHaveLength(2);
  });

  it('waits for the offer of a greater id, answers both ways and acknowledges the signals', async () => {
    const mesh = call('m');
    reply.participants.push(person('z'));
    await mesh.start();
    await tick(0);
    expect(sent()).toEqual([]);
    reply = {
      ...reply,
      signals: [
        { id: 7, from: 'z', data: JSON.stringify({ description: { type: 'offer', sdp: 'x' } }) },
        { id: 8, from: 'z', data: JSON.stringify({ candidates: [{ candidate: 'c1' }] }) },
        { id: 9, from: 'gone', data: '{}' },
      ],
    };
    await tick();
    const [pc] = connections;
    expect(sent()[0]).toMatchObject({ to: 'z', description: { type: 'answer' } });
    expect(pc.transceivers.map((t) => t.direction)).toEqual(['sendrecv', 'sendrecv']);
    expect(pc.candidates).toEqual([{ candidate: 'c1' }]);
    await tick();
    expect(api.sync.mock.calls.some(([, , body]) => (body as { received: number[] }).received.join() === '7,8,9')).toBe(true);

    pc.onicecandidate!({ candidate: { toJSON: () => ({ candidate: 'mine' }) } });
    pc.onicecandidate!({ candidate: null });
    await tick(0);
    expect(sent()[1]).toEqual({ to: 'z', candidates: [{ candidate: 'mine' }] });

    reply = { ...reply, participants: [person('m', true)] };
    await tick();
    expect(pc.closed).toBe(true);
    expect(state.peers).toEqual([]);
  });

  it('says when the server is silent, then recovers', async () => {
    const mesh = call('m');
    await mesh.start();
    api.sync.mockRejectedValue(new Error('network'));
    await tick(3500);
    expect(state).toMatchObject({ status: 'live', offline: true });
    api.sync.mockImplementation(async () => reply);
    await tick(1500);
    expect(state.offline).toBe(false);
    await mesh.say('Bonjour');
    expect(api.chat).toHaveBeenCalledWith('app', 'm', 'Bonjour');
    mesh.leave();
    mesh.leave();
    expect(api.leave).toHaveBeenCalledTimes(1);
    expect(state.status).toBe('left');
  });

  it.each([[404, 'replaced'], [409, 'closed']])('stops on %i: %s', async (status, expected) => {
    const mesh = call('m');
    await mesh.start();
    api.sync.mockRejectedValue(new HttpError(status, 'Fin'));
    await tick();
    expect(state.status).toBe(expected);
    const calls = api.sync.mock.calls.length;
    await tick(5000);
    expect(api.sync).toHaveBeenCalledTimes(calls);
  });

  it('reports a refused entry, and leaves a room entered after hanging up', async () => {
    const refused = call('m');
    api.join.mockRejectedValue(new HttpError(409, 'La salle d’entretien est complète'));
    await refused.start();
    expect(state).toMatchObject({ status: 'failed', error: 'La salle d’entretien est complète' });

    const late = call('m');
    const entering = late.start();
    late.leave();
    await entering;
    expect(api.leave).toHaveBeenCalledWith('app', 'm');
    expect(api.sync).not.toHaveBeenCalled();
  });
});
