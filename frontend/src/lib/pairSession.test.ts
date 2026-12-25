import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataHub } from './dataHub';
import { PairSession, type PairView } from './pairSession';

class Channel {
  readyState = 'connecting';
  binaryType = '';
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
  other: Channel | null = null;
  largest = 0;
  send(frame: Uint8Array) {
    this.largest = Math.max(this.largest, frame.length);
    this.other?.onmessage?.({ data: frame.slice().buffer });
  }
}

function person(id: string) {
  const hub = new DataHub();
  let view: PairView | undefined;
  const session = new PairSession(hub, (v) => (view = v));
  return { id, hub, session, view: () => view };
}
type Person = ReturnType<typeof person>;

function connect(a: Person, b: Person) {
  const [ca, cb] = [new Channel(), new Channel()];
  a.hub.open(b.id, { createDataChannel: () => ca } as unknown as RTCPeerConnection);
  b.hub.open(a.id, { createDataChannel: () => cb } as unknown as RTCPeerConnection);
  ca.other = cb;
  cb.other = ca;
  ca.readyState = cb.readyState = 'open';
  ca.onopen!();
  cb.onopen!();
  return [ca, cb];
}
function cut(a: Person, b: Person) {
  a.hub.close(b.id);
  b.hub.close(a.id);
}
const run = { status: 'OK' as const, stdout: 'x'.repeat(20_000), stderr: '', durationMs: 5 };

describe('shared editor (FE-CODE-04)', () => {
  const people: Person[] = [];
  const add = (id: string) => {
    const p = person(id);
    people.push(p);
    return p;
  };
  afterEach(() => people.splice(0).forEach((p) => p.session.destroy()));

  it('brings a newcomer up to date and shares what follows', () => {
    const [a, b] = [add('a'), add('b')];
    a.session.start();
    a.session.setLanguage('SQL');
    a.session.text.insert(0, 'SELECT 1;');
    connect(a, b);
    expect(b.session.text.toString()).toBe('SELECT 1;');
    expect(b.session.view()).toMatchObject({ language: 'SQL', started: true, run: null });
    b.session.setInput('CREATE TABLE t(a);');
    b.session.setRun(run, 'Nora');
    expect(a.view()).toMatchObject({ input: 'CREATE TABLE t(a);', run: { by: 'Nora' } });
    expect(a.view()!.run!.stdout).toHaveLength(10_000);
  });

  it('merges what each wrote during a cut', () => {
    const [a, b] = [add('a'), add('b')];
    connect(a, b);
    a.session.text.insert(0, 'milieu');
    cut(a, b);
    a.session.text.insert(0, 'debut ');
    b.session.text.insert(6, ' fin');
    connect(a, b);
    expect(a.session.text.toString()).toBe('debut milieu fin');
    expect(b.session.text.toString()).toBe('debut milieu fin');
  });

  it('passes changes on between two people who cannot reach each other', () => {
    const [a, b, c] = [add('a'), add('b'), add('c')];
    connect(a, b);
    connect(b, c);
    a.session.text.insert(0, 'bonjour');
    expect(c.session.text.toString()).toBe('bonjour');
  });

  it('cuts a long program into messages every browser accepts', () => {
    const [a, b] = [add('a'), add('b')];
    const [channel] = connect(a, b);
    const code = 'é'.repeat(40_000);
    a.session.text.insert(0, code);
    expect(b.session.text.toString()).toBe(code);
    expect(channel.largest).toBeLessThanOrEqual(16_001);
  });

  it('shows the cursor of the others until they leave', () => {
    const [a, b] = [add('a'), add('b')];
    a.session.setName('Omar');
    connect(a, b);
    const names = () => [...b.session.awareness.getStates().values()].map((s) => s.user?.name).filter(Boolean);
    expect(names()).toEqual(['Omar']);
    a.session.setName('Omar T.');
    expect(names()).toEqual(['Omar T.']);
    cut(a, b);
    expect(names()).toEqual([]);
  });

  it('ignores a broken message, an endless one and a closed channel', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const [a, b] = [add('a'), add('b')];
    const [channel, back] = connect(a, b);
    a.session.text.insert(0, 'ok');
    channel.send(new Uint8Array([]));
    channel.send(new Uint8Array([1, 0, 99, 99]));
    channel.send(new Uint8Array([1, 1, 200]));
    const part = new Uint8Array(1_000_000);
    for (let i = 0; i < 5; i++) channel.send(part);
    a.session.text.insert(2, '!');
    expect(b.session.text.toString()).toBe('ok!');
    back.send = () => {
      throw new Error('closing');
    };
    b.session.text.insert(3, '?');
    expect(a.session.text.toString()).toBe('ok!');
  });

  it('falls back to safe values when another browser shares nonsense', () => {
    const a = add('a');
    const map = a.session.doc.getMap('session');
    map.set('language', 'COBOL');
    map.set('input', 12);
    map.set('run', { stdout: 3 });
    expect(a.session.view()).toEqual({ language: 'PYTHON', input: '', run: null, started: false });
  });
});
