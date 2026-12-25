// Ce que les candidats connaissent de Node pour lire l'entrée et écrire le résultat, en plus de console.log.
(() => {
  let input = null;
  let position = 0;
  const all = () => (input ??= std.in.readAsString());
  const define = (name, value) => Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });

  // Appelée par app/worker.py à la fin du programme, qui ne peut pas la remplacer.
  const { out } = std;
  Object.defineProperty(globalThis, 'flushOutput', { value: () => out.flush() });

  /** Toute l'entrée. */
  define('readInput', () => all());
  /** La ligne suivante, null à la fin. */
  define('readLine', () => {
    const text = all();
    if (position >= text.length) return null;
    const end = text.indexOf('\n', position);
    const line = text.slice(position, end < 0 ? text.length : end);
    position = end < 0 ? text.length : end + 1;
    return line.replace(/\r$/, '');
  });

  const fs = {
    readFileSync(path) {
      if (path === 0 || path === '/dev/stdin') return all();
      throw new Error('Seule l’entrée standard peut être lue : readFileSync(0)');
    },
  };
  define('require', (name) => {
    if (name === 'fs' || name === 'node:fs') return fs;
    throw new Error(`Module indisponible : ${name}`);
  });
  define('process', {
    argv: ['node', 'main.js'],
    env: {},
    exit: (code = 0) => std.exit(code),
    stdout: {
      write(text) {
        std.out.puts(String(text));
        return true;
      },
    },
  });
  for (const name of ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval']) define(name, os[name]);

  /** Objets et tableaux affichés comme par Node, sur une seule ligne. */
  function show(value, parents = []) {
    if (typeof value === 'string') return parents.length ? `'${value}'` : value;
    if (typeof value === 'bigint') return `${value}n`;
    if (Object.is(value, -0)) return '-0';
    if (typeof value === 'function') return `[Function: ${value.name || '(anonymous)'}]`;
    if (typeof value !== 'object' || value === null) return String(value);
    if (value instanceof Error) return value.stack ? `${value}\n${value.stack}`.trimEnd() : String(value);
    if (value instanceof Date) return value.toISOString();
    if (value instanceof RegExp) return String(value);
    if (parents.includes(value)) return '[Circular]';
    const inside = [...parents, value];
    const wrap = (open, items, close) => (items.length ? `${open} ${items.join(', ')} ${close}` : open + close);
    if (Array.isArray(value)) return wrap('[', Array.from(value, (item) => show(item, inside)), ']');
    if (value instanceof Set) return wrap(`Set(${value.size}) {`, [...value].map((item) => show(item, inside)), '}');
    if (value instanceof Map) {
      return wrap(`Map(${value.size}) {`, [...value].map(([k, v]) => `${show(k, inside)} => ${show(v, inside)}`), '}');
    }
    const name = value.constructor && value.constructor !== Object ? `${value.constructor.name} ` : '';
    const key = (k) => (/^[\w$]+$/.test(k) ? k : `'${k}'`);
    return name + wrap('{', Object.entries(value).map(([k, v]) => `${key(k)}: ${show(v, inside)}`), '}');
  }
  const print = (stream) => (...args) => stream.puts(`${args.map((arg) => show(arg)).join(' ')}\n`);
  console.log = console.info = console.debug = print(std.out);
  console.error = console.warn = print(std.err);
})();
