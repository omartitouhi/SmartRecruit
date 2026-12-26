import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberSource, sourceOf, withSource } from './applicationSource';

beforeEach(() => sessionStorage.clear());

describe('source of an application (FE-DASH-05)', () => {
  it('keeps the source of each offer from its address', () => {
    expect(withSource('/jobs/j1', 'widget')).toBe('/jobs/j1?src=widget');
    rememberSource('/jobs/j1', '?src=widget');
    rememberSource('/candidate/jobs/j2', '?src=alert');
    rememberSource('/candidate/jobs/j2', '');
    expect([sourceOf('j1'), sourceOf('j2'), sourceOf('j3')]).toEqual(['WIDGET', 'JOB_ALERT', undefined]);
  });

  it('ignores an unknown source and other pages', () => {
    rememberSource('/jobs/j1', '?src=constructor');
    rememberSource('/companies/j1', '?src=widget');
    expect(sourceOf('j1')).toBeUndefined();
  });

  it('works without storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    rememberSource('/jobs/j1', '?src=widget');
    expect(sourceOf('j1')).toBeUndefined();
    vi.restoreAllMocks();
  });
});
