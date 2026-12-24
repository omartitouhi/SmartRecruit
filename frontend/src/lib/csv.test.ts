import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadCsv, openBlob, slugify, toCsv } from './csv';

const createObjectURL = vi.fn((_blob: Blob) => 'blob:file');
const revokeObjectURL = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(URL, { createObjectURL, revokeObjectURL }); // missing in jsdom
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
});

describe('files offered by the browser', () => {
  it('downloads a CSV under its name, then frees it', () => {
    let clicked = {};
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked = { download: this.download, href: this.href };
    });
    downloadCsv('candidatures.csv', 'a;b');
    expect(clicked).toEqual({ download: 'candidatures.csv', href: 'blob:file' });
    expect(createObjectURL.mock.calls[0][0].type).toBe('text/csv;charset=utf-8');
    expect(document.querySelector('a')).toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:file');
  });

  it('opens a CV in a new tab without giving it access to this page', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    openBlob(new Blob(['%PDF']));
    expect(open).toHaveBeenCalledWith('blob:file', '_blank', 'noopener');
    vi.advanceTimersByTime(60_000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:file');
  });
});

describe('CSV text and file names', () => {
  it('leaves empty cells empty and neutralises formulas', () => {
    expect(toCsv([[null, undefined, 0, '=1+1']]).slice(1)).toBe(";;0;'=1+1\r\n");
  });

  it('makes a file name of any title', () => {
    expect(slugify('Développeur·se backend Java')).toBe('developpeur-se-backend-java');
    expect(slugify('مهندس')).toBe('export');
  });
});
