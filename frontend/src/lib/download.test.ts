import { describe, expect, it } from 'vitest';
import { filenameFromDisposition } from './download';

describe('filenameFromDisposition', () => {
  it('reads the attachment file name', () => {
    expect(filenameFromDisposition('attachment; filename="smartrecruit-export-2026-12-19.json"')).toBe(
      'smartrecruit-export-2026-12-19.json',
    );
    expect(filenameFromDisposition("attachment; filename*=UTF-8''donn%C3%A9es.json")).toBe('données.json');
    expect(filenameFromDisposition(undefined)).toBeNull();
    expect(filenameFromDisposition('inline')).toBeNull();
  });
});
