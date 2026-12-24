import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// findBy and waitFor give up after 1 s by default: too short on a loaded CI machine.
configure({ asyncUtilTimeout: 5000 });

// Recent Node versions ship an experimental global localStorage that shadows jsdom's: without a storage file it is
// undefined (Node 26) or has no clear() (Node 22-25).
// fall back to an in-memory Storage so the tests behave the same on every Node.
if (typeof globalThis.localStorage?.clear !== 'function') {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, String(value)),
    removeItem: (key: string) => void data.delete(key),
    clear: () => data.clear(),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  } satisfies Storage);
}

// The mock gateway waits 200-500 ms per call to feel real; tests do not.
vi.mock('../api/mock/store', async (original) => ({
  ...(await original<typeof import('../api/mock/store')>()),
  delay: () => Promise.resolve(),
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

// jsdom 31 refuses to capture a pointer that only exists in a fired event.
Element.prototype.setPointerCapture = () => {};

// No test reaches the network. A call that is not faked fails at once on every system: a refused connection takes 2 s on
// Windows and nothing on Linux, so a test could pass on one and fail on the other.
XMLHttpRequest.prototype.send = function (this: XMLHttpRequest) {
  queueMicrotask(() => this.dispatchEvent(new ProgressEvent('error')));
};
