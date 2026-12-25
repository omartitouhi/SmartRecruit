import { createDecoder, readVarUint, readVarUint8Array } from 'lib0/decoding';
import { createEncoder, length, toUint8Array, writeVarUint, writeVarUint8Array } from 'lib0/encoding';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { readSyncMessage, writeSyncStep1, writeUpdate } from 'y-protocols/sync';
import * as Y from 'yjs';
import type { CodeLanguage, RunResult } from '../types';
import { CODE_LANGUAGES } from './code';
import type { DataHub } from './dataHub';

/**
 * Éditeur partagé d'un entretien (FE-CODE-04). Chaque navigateur a sa copie du document (Yjs) et envoie ses
 * changements aux autres par l'appel ; les copies convergent toujours, même après une coupure.
 */
export interface SharedRun extends RunResult {
  /** Qui a lancé le code. */
  by: string;
}

export interface PairView {
  language: CodeLanguage;
  input: string;
  run: SharedRun | null;
  /** Quelqu'un a ouvert l'éditeur ou écrit : les autres l'ouvrent aussi. */
  started: boolean;
}

const SYNC = 0;
const AWARENESS = 1;
/** Curseurs effacés ici parce que leur participant est parti. */
const LEFT = 'left';
/** Un résultat reste dans l'historique du document partagé : on n'en garde que ce qui se lit. */
const OUTPUT_MAX = 10_000;
/** Teintes lisibles avec un nom en blanc. */
const COLOURS = ['#8a1f7a', '#1c6b32', '#8f4300', '#004e9f', '#7a271a', '#3b4a9e'];

export class PairSession {
  readonly doc = new Y.Doc();
  readonly text = this.doc.getText('code');
  readonly awareness = new Awareness(this.doc);
  private readonly shared = this.doc.getMap<unknown>('session');
  /** Curseurs annoncés par chaque participant, à effacer quand il part. */
  private readonly cursors = new Map<string, Set<number>>();
  private readonly stopListening: () => void;
  private readonly hub: DataHub;

  constructor(hub: DataHub, onChange: (view: PairView) => void) {
    this.hub = hub;
    this.shared.observe(() => onChange(this.view()));
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      const encoder = createEncoder();
      writeVarUint(encoder, SYNC);
      writeUpdate(encoder, update);
      // Passed on to the others too: two participants may not be able to reach each other directly.
      hub.send(toUint8Array(encoder), { except: typeof origin === 'string' ? origin : undefined });
    });
    this.awareness.on('update', ({ added, updated, removed }: Record<'added' | 'updated' | 'removed', number[]>, origin: unknown) => {
      if (origin === 'local') {
        hub.send(this.presence([...added, ...updated, ...removed]));
      } else if (origin !== LEFT && origin !== 'timeout') {
        const known = this.cursors.get(origin as string) ?? new Set();
        for (const id of added) known.add(id);
        this.cursors.set(origin as string, known);
      }
    });
    this.stopListening = hub.listen({
      onOpen: (peerId) => {
        const encoder = createEncoder();
        writeVarUint(encoder, SYNC);
        writeSyncStep1(encoder, this.doc);
        hub.send(toUint8Array(encoder), { to: peerId });
        hub.send(this.presence([this.doc.clientID]), { to: peerId });
      },
      onMessage: (peerId, bytes) => this.receive(peerId, bytes),
      onClose: (peerId) => {
        removeAwarenessStates(this.awareness, [...(this.cursors.get(peerId) ?? [])], LEFT);
        this.cursors.delete(peerId);
      },
    });
  }

  view(): PairView {
    const language = this.shared.get('language') as CodeLanguage;
    const input = this.shared.get('input');
    const run = this.shared.get('run') as SharedRun | undefined;
    return {
      language: CODE_LANGUAGES.includes(language) ? language : 'PYTHON',
      input: typeof input === 'string' ? input : '',
      run: run && typeof run.stdout === 'string' && typeof run.stderr === 'string' ? run : null,
      started: this.shared.get('started') === true,
    };
  }

  setName(name: string) {
    const color = COLOURS[this.doc.clientID % COLOURS.length];
    this.awareness.setLocalStateField('user', { name, color, colorLight: `${color}33` });
  }

  start() {
    if (this.shared.get('started') !== true) this.shared.set('started', true);
  }

  setLanguage(language: CodeLanguage) {
    this.shared.set('language', language);
  }

  setInput(input: string) {
    this.shared.set('input', input);
  }

  setRun(result: RunResult, by: string) {
    this.shared.set('run', {
      ...result, stdout: result.stdout.slice(0, OUTPUT_MAX), stderr: result.stderr.slice(0, OUTPUT_MAX), by,
    } satisfies SharedRun);
  }

  destroy() {
    this.awareness.setLocalState(null);
    this.stopListening();
    this.awareness.destroy();
    this.doc.destroy();
  }

  private presence(clients: number[]) {
    const encoder = createEncoder();
    writeVarUint(encoder, AWARENESS);
    writeVarUint8Array(encoder, encodeAwarenessUpdate(this.awareness, clients));
    return toUint8Array(encoder);
  }

  private receive(peerId: string, bytes: Uint8Array<ArrayBuffer>) {
    try {
      const decoder = createDecoder(bytes);
      if (readVarUint(decoder) === AWARENESS) {
        applyAwarenessUpdate(this.awareness, readVarUint8Array(decoder), peerId);
        return;
      }
      const reply = createEncoder();
      writeVarUint(reply, SYNC);
      const header = length(reply);
      readSyncMessage(decoder, reply, this.doc, peerId);
      if (length(reply) > header) this.hub.send(toUint8Array(reply), { to: peerId });
    } catch (error) {
      // Another browser's message must not break the call.
      console.warn('shared editor:', error);
    }
  }
}
