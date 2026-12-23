import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Presence } from '../api/coaching';
import { captureFrame, encodeWav, record } from './recorder';
import { frenchVoiceKind, speak } from './speak';
import { framingAdvice, overallScore, speakingPace, type Exchange } from './videoPractice';
import { FakeStream, FakeTrack } from '../test/media';

const bytes = (blob: Blob) =>
  new Promise<ArrayBuffer>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(blob);
  });

const good: Presence = { faceVisible: true, centered: true, lookingAtCamera: true, lighting: 'GOOD', tidyBackground: true };
const exchange = (score: number, presence: Presence | null = null, answer = 'mot '.repeat(50), seconds: number | null = 20): Exchange => ({
  answer, seconds, feedback: { question: 'Q', score, strengths: [], improvements: [], followUp: null, presence, engine: 'rules' },
});

describe('simulation report (AI-INT-03)', () => {
  it('averages the answers', () => {
    expect(overallScore([])).toBe(0);
    expect(overallScore([exchange(80), exchange(45)])).toBe(63);
  });

  it('only keeps framing advice seen on most images', () => {
    expect(framingAdvice([exchange(50)])).toBeNull();
    expect(framingAdvice([exchange(50, good)])).toEqual([]);
    const dark = { ...good, lighting: 'DARK' as const };
    expect(framingAdvice([exchange(50, dark), exchange(50, good)])).toEqual([]);
    expect(framingAdvice([exchange(50, dark), exchange(50, dark), exchange(50, good)])).toEqual([expect.stringContaining('sombre')]);
    // An invisible face says nothing about where it looks.
    expect(framingAdvice([exchange(50, { ...good, faceVisible: false, centered: false, lookingAtCamera: false })])).toHaveLength(1);
  });

  it('measures the pace on spoken answers only', () => {
    expect(speakingPace([exchange(50, null, 'court', 5)])).toBeNull();
    expect(speakingPace([exchange(50, null, 'écrit', null)])).toBeNull();
    expect(speakingPace([exchange(50)])).toMatchObject({ wordsPerMinute: 150, advice: expect.stringContaining('facile') });
    expect(speakingPace([exchange(50, null, 'mot '.repeat(100))])?.advice).toContain('vite');
    expect(speakingPace([exchange(50, null, 'mot '.repeat(10))])?.advice).toContain('silences');
  });
});

describe('recording', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('writes a 16 kHz mono WAV', async () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 2]));
    const view = new DataView(await bytes(wav));
    expect(wav.size).toBe(52);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint16(22, true)).toBe(1);
    expect([44, 46, 48, 50].map((at) => view.getInt16(at, true))).toEqual([0, 32767, -32768, 32767]);
  });

  it('converts what the browser recorded', async () => {
    class Recorder {
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['son']) });
        this.onstop?.();
      }
    }
    class Context {
      length: number;
      constructor(_channels: number, length: number) {
        this.length = length;
      }
      async decodeAudioData() {
        return { length: 8 };
      }
      createBufferSource() {
        return { connect() {}, start() {} };
      }
      async startRendering() {
        return { getChannelData: () => new Float32Array(this.length) };
      }
    }
    vi.stubGlobal('MediaRecorder', Recorder);
    vi.stubGlobal('MediaStream', FakeStream);
    vi.stubGlobal('OfflineAudioContext', Context);
    vi.stubGlobal('Blob', class extends Blob {
      arrayBuffer = async () => new ArrayBuffer(3);
    });
    const recording = record(new FakeTrack('audio') as unknown as MediaStreamTrack);
    expect((await recording.stop()).size).toBe(44 + 16);
    recording.cancel();
  });

  it('has no frame without a picture', () => {
    expect(captureFrame(null)).toBeNull();
    expect(captureFrame(document.createElement('video'))).toBeNull();
  });
});

describe('spoken question', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('goes on at once without a local French voice, and otherwise when the reading ends', async () => {
    expect(frenchVoiceKind()).toBe('none');
    await speak('Bonjour').done;
    const said: { voice: unknown; onend?: () => void }[] = [];
    const voices = [{ lang: 'fr-FR', localService: false }, { lang: 'fr-FR', localService: true }];
    vi.stubGlobal('SpeechSynthesisUtterance', class {});
    vi.stubGlobal('speechSynthesis', { getVoices: () => voices, cancel: vi.fn(), speak: (u: (typeof said)[number]) => said.push(u) });
    const reading = speak('Bonjour');
    expect(said[0].voice).toBe(voices[1]);
    said[0].onend!();
    await reading.done;
    expect(frenchVoiceKind()).toBe('local');
    voices.pop();
    // Online only: silent unless the candidate agreed.
    expect(frenchVoiceKind()).toBe('online');
    await speak('Bonjour').done;
    expect(said).toHaveLength(1);
    const cut = speak('Encore', true);
    cut.cancel();
    await cut.done;
  });
});
