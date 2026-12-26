import { record, type Recording } from './recorder';

/** Volume moyen au-dessus duquel quelqu'un parle ; le navigateur a déjà réduit le bruit de fond. */
const VOICE_RMS = 0.01;
const BLOCK_MS = 50;
const LISTEN_EVERY_MS = 250;
/** Sans parole, l'enregistrement en cours est jeté : rien d'un long silence n'est gardé ni envoyé. */
const DROP_SILENCE_MS = 5000;
/** Un passage finit à une pause : courte s'il est déjà long, nette sinon. */
const LONG_ENOUGH_MS = 6000;
const SHORT_PAUSE_MS = 1200;
const CLEAR_PAUSE_MS = 2500;
/** Le serveur refuse plus d'une minute. */
const MAX_PASSAGE_MS = 50_000;
/** Plus court, c'est un bruit. */
const MIN_VOICE_MS = 150;

/** Il y a combien de temps on a commencé, puis cessé, de parler dans ces échantillons ; null sans voix. */
export function voiceIn(samples: Float32Array, rate: number): { first: number; last: number } | null {
  const block = Math.max(1, Math.round((rate * BLOCK_MS) / 1000));
  let first: number | null = null;
  let last = 0;
  for (let at = 0; at + block <= samples.length; at += block) {
    let sum = 0;
    for (let i = at; i < at + block; i++) sum += samples[i] * samples[i];
    if (Math.sqrt(sum / block) < VOICE_RMS) continue;
    first ??= ((samples.length - at) / rate) * 1000;
    last = ((samples.length - at - block) / rate) * 1000;
  }
  return first === null ? null : { first, last };
}

/** Décide où finit un passage, d'après la voix entendue. Les heures sont en millisecondes. */
export class PassageCutter {
  private startedAt: number;
  private first: number | null = null;
  private last = 0;

  constructor(now: number) {
    this.startedAt = now;
  }

  /** Début de la parole dans le passage en cours. */
  get spokenFrom() {
    return this.first !== null && this.last - this.first >= MIN_VOICE_MS ? this.first : null;
  }

  hear(voice: { first: number; last: number } | null, now: number): 'go' | 'cut' | 'drop' {
    if (voice) {
      this.first ??= Math.max(this.startedAt, now - voice.first);
      this.last = now - voice.last;
    }
    if (this.first === null) return now - this.startedAt >= DROP_SILENCE_MS ? 'drop' : 'go';
    const pause = now - this.last;
    if (pause >= CLEAR_PAUSE_MS || (pause >= SHORT_PAUSE_MS && this.last - this.first >= LONG_ENOUGH_MS)) {
      return this.spokenFrom === null ? 'drop' : 'cut';
    }
    return now - this.startedAt >= MAX_PASSAGE_MS ? 'cut' : 'go';
  }
}

export interface SpokenPassage {
  wav: Blob;
  /** `Date.now()` au début de la parole. */
  startedAt: number;
}

/** Écoute un micro et rend ce qui s'y dit, passage par passage. Un micro coupé ne donne que du silence. */
export function listen(track: MediaStreamTrack, onPassage: (passage: SpokenPassage) => void) {
  const context = new AudioContext();
  const source = context.createMediaStreamSource(new MediaStream([track]));
  const analyser = context.createAnalyser();
  // The widest window: a hidden tab only wakes up once a second, and must still hear most of it.
  analyser.fftSize = 32_768;
  source.connect(analyser);
  void context.resume();
  const samples = new Float32Array(analyser.fftSize);
  let recording = record(track);
  let cutter = new PassageCutter(Date.now());

  const finish = (sound: Recording, startedAt: number) =>
    void sound.stop().then(
      (wav) => onPassage({ wav, startedAt }),
      // An unreadable passage: the next ones are still good.
      () => undefined,
    );

  const timer = setInterval(() => {
    const now = Date.now();
    analyser.getFloatTimeDomainData(samples);
    const next = cutter.hear(voiceIn(samples, context.sampleRate), now);
    if (next === 'go') return;
    const [done, spokenFrom] = [recording, cutter.spokenFrom];
    if (track.readyState === 'ended') return;
    // The next recording starts before this one ends: no word falls between two.
    recording = record(track);
    cutter = new PassageCutter(now);
    if (next === 'cut' && spokenFrom !== null) finish(done, spokenFrom);
    else done.cancel();
  }, LISTEN_EVERY_MS);

  /** `keep` : ce qui vient d'être dit est encore noté, quand on quitte l'appel par exemple. */
  return (keep: boolean) => {
    clearInterval(timer);
    const startedAt = cutter.spokenFrom;
    if (keep && startedAt !== null) finish(recording, startedAt);
    else recording.cancel();
    void context.close();
  };
}

const RETRY_AFTER_MS = [2000, 5000, 10_000, 20_000];
/** Réponses qui ne changeront pas : notes arrêtées, salle fermée, son illisible. */
const FINAL = [400, 401, 403, 404, 409, 413];

/**
 * Envoie les passages un par un, et de nouveau après une coupure. `onLost` : un passage n'a pas pu être noté.
 */
export function passageSender(send: (id: string, secondsAgo: number, wav: Blob) => Promise<void>, onLost: () => void) {
  let queue = Promise.resolve();
  return ({ wav, startedAt }: SpokenPassage) => {
    const id = crypto.randomUUID();
    const deliver = async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await send(id, (Date.now() - startedAt) / 1000, wav);
        } catch (error) {
          const status = (error as { status?: number }).status ?? (error as { response?: { status?: number } }).response?.status;
          // Stopped or over: not a loss.
          if (status === 409 || status === 403 || status === 404) return;
          if ((status && FINAL.includes(status)) || attempt >= RETRY_AFTER_MS.length) return onLost();
          await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS[attempt]));
        }
      }
    };
    queue = queue.then(deliver);
    return queue;
  };
}
