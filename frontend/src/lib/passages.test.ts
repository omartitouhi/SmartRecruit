import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeStream, FakeTrack } from '../test/media';
import { listen, PassageCutter, passageSender, voiceIn } from './passages';

const RATE = 16_000;
const tone = (ms: number, level = 0.2) => Float32Array.from({ length: (RATE * ms) / 1000 }, (_, i) => level * Math.sin(i / 3));
const join = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((p) => [...p]));

describe('voice in a sound', () => {
  it('tells how long ago speech started and stopped', () => {
    expect(voiceIn(join(tone(100, 0), tone(200), tone(300, 0)), RATE)).toEqual({ first: 500, last: 300 });
    expect(voiceIn(tone(400, 0.003), RATE)).toBeNull();
  });
});

describe('where a passage ends', () => {
  /** Speaks between the given times, listening every 250 ms, until something other than « go ». */
  function until(spoken: [number, number][], from = 0) {
    const cutter = new PassageCutter(from);
    for (let now = from + 250; ; now += 250) {
      const speaking = spoken.some(([a, b]) => now > a && now <= b);
      const next = cutter.hear(speaking ? { first: 250, last: 0 } : null, now);
      if (next !== 'go') return { next, now, spokenFrom: cutter.spokenFrom };
    }
  }

  it('waits for a clear pause after a short answer, a shorter one after a long answer', () => {
    expect(until([[1000, 3000]])).toEqual({ next: 'cut', now: 5500, spokenFrom: 1000 });
    expect(until([[1000, 9000]])).toEqual({ next: 'cut', now: 10_250, spokenFrom: 1000 });
  });

  it('keeps going through a hesitation', () => {
    expect(until([[0, 2000], [4000, 5000]]).now).toBe(7500);
  });

  it('cuts a monologue before the limit of the server, and drops silences', () => {
    expect(until([[0, 99_000]])).toMatchObject({ next: 'cut', now: 50_000 });
    expect(until([])).toEqual({ next: 'drop', now: 5000, spokenFrom: null });
  });

  it('drops a mere noise', () => {
    const cutter = new PassageCutter(0);
    cutter.hear({ first: 100, last: 50 }, 1000);
    expect(cutter.hear(null, 4000)).toBe('drop');
  });
});

describe('listening to a microphone', () => {
  let level = 0;
  const recorders: FakeRecorder[] = [];
  class FakeRecorder {
    state = 'recording';
    mimeType = 'audio/webm';
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    constructor() {
      recorders.push(this);
    }
    start() {}
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['x']) });
      this.onstop?.();
    }
  }
  class FakeContext {
    sampleRate = RATE;
    destination = {};
    createMediaStreamSource = () => ({ connect: vi.fn() });
    createAnalyser = () => ({ fftSize: 0, getFloatTimeDomainData: (s: Float32Array) => void s.fill(level) });
    resume = vi.fn(async () => {});
    close = vi.fn(async () => {});
    decodeAudioData = vi.fn(async () => ({ length: 1600 }));
    createBufferSource = () => ({ connect: vi.fn(), start: vi.fn() });
    startRendering = async () => ({ getChannelData: () => new Float32Array(1600) });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    recorders.length = 0;
    level = 0;
    vi.stubGlobal('MediaStream', FakeStream);
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    vi.stubGlobal('AudioContext', FakeContext);
    vi.stubGlobal('OfflineAudioContext', FakeContext);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const start = () => {
    const heard = vi.fn();
    return { heard, stop: listen(new FakeTrack('audio') as unknown as MediaStreamTrack, heard) };
  };
  const speak = async (ms: number) => {
    level = 0.2;
    await vi.advanceTimersByTimeAsync(ms);
    level = 0;
  };

  it('gives each passage, and keeps nothing of a long silence', async () => {
    const { heard, stop } = start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(recorders).toHaveLength(2);
    await speak(3000);
    await vi.advanceTimersByTimeAsync(3000);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard.mock.calls[0][0].wav.type).toBe('audio/wav');
    stop(true);
    await vi.advanceTimersByTimeAsync(10);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(recorders.every((r) => r.state === 'inactive')).toBe(true);
  });

  it('gives the last words when the call ends, not when the notes are stopped', async () => {
    const ended = start();
    await speak(1000);
    ended.stop(true);
    await vi.advanceTimersByTimeAsync(10);
    expect(ended.heard).toHaveBeenCalledTimes(1);

    const stopped = start();
    await speak(1000);
    stopped.stop(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(stopped.heard).not.toHaveBeenCalled();
  });
});

describe('sending the passages', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const passage = () => ({ wav: new Blob(['x']), startedAt: Date.now() });

  it('sends one at a time and tries again with the same id after a failure', async () => {
    const send = vi.fn().mockRejectedValueOnce({ response: { status: 503 } }).mockResolvedValue(undefined);
    const lost = vi.fn();
    const add = passageSender(send, lost);
    const first = add(passage());
    const second = add(passage());
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    await Promise.all([first, second]);
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[1][0]).toBe(send.mock.calls[0][0]);
    expect(send.mock.calls[1][1]).toBe(2);
    expect(send.mock.calls[2][0]).not.toBe(send.mock.calls[0][0]);
    expect(lost).not.toHaveBeenCalled();
  });

  it('counts what could not be noted, but not what came after the notes were stopped', async () => {
    const send = vi.fn().mockRejectedValue(new Error('network'));
    const lost = vi.fn();
    const add = passageSender(send, lost);
    const sent = add(passage());
    await vi.advanceTimersByTimeAsync(40_000);
    await sent;
    expect(send).toHaveBeenCalledTimes(5);
    expect(lost).toHaveBeenCalledTimes(1);
    send.mockRejectedValue({ status: 409 });
    await add(passage());
    expect(lost).toHaveBeenCalledTimes(1);
    send.mockRejectedValue({ status: 400 });
    await add(passage());
    expect(lost).toHaveBeenCalledTimes(2);
  });
});
