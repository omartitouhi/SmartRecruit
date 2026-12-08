import { describe, expect, it } from 'vitest';
import { isEnabled } from './featureFlags';

describe('isEnabled', () => {
  it('is off only when the flag is explicitly false', () => {
    expect(isEnabled({ 'ai-recommendation': false }, 'ai-recommendation')).toBe(false);
    expect(isEnabled({ 'ai-recommendation': true }, 'ai-recommendation')).toBe(true);
    expect(isEnabled({}, 'ai-recommendation')).toBe(true);
  });
});
