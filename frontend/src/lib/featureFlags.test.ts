import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('isEnabled', () => {
  it('is off only when the flag is explicitly false', async () => {
    const { isEnabled } = await import('./featureFlags');
    expect(isEnabled({ 'ai-recommendation': false }, 'ai-recommendation')).toBe(false);
    expect(isEnabled({ 'ai-recommendation': true }, 'ai-recommendation')).toBe(true);
    expect(isEnabled({}, 'ai-recommendation')).toBe(true);
  });
});

describe('flags of the gateway (BE-OPS-18)', () => {
  // The flags are kept for the life of the page: each test needs fresh modules.
  beforeEach(() => vi.resetModules());
  async function load(reply: { status?: number; data?: unknown }) {
    const { mockHttp } = await import('../test/http');
    const calls = mockHttp(() => reply);
    return { calls, ...(await import('./featureFlags')) };
  }

  it('hides a feature once the gateway says it is off, with a single request', async () => {
    const { calls, useFeatureFlag, loadFeatureFlags } = await load({ data: { flags: { 'ai-recommendation': false } } });
    const { result } = renderHook(() => useFeatureFlag('ai-recommendation'));
    expect(result.current).toBe(true);
    await waitFor(() => expect(result.current).toBe(false));
    await loadFeatureFlags();
    expect(calls.map((c) => c.url)).toEqual(['/flags']);
  });

  it('keeps every feature when the gateway cannot be reached', async () => {
    const { loadFeatureFlags, isEnabled } = await load({ status: 502 });
    expect(isEnabled(await loadFeatureFlags(), 'ai-recommendation')).toBe(true);
  });

  it('ignores an answer that comes after the component is gone', async () => {
    const { useFeatureFlag, loadFeatureFlags } = await load({ data: { flags: { x: false } } });
    const { result, unmount } = renderHook(() => useFeatureFlag('x'));
    unmount();
    await loadFeatureFlags();
    expect(result.current).toBe(true);
  });

  it('asks nothing in demo mode', async () => {
    vi.stubEnv('VITE_USE_MOCKS', 'true');
    const { calls, loadFeatureFlags } = await load({ data: { flags: { x: false } } });
    expect(await loadFeatureFlags()).toEqual({});
    expect(calls).toHaveLength(0);
    vi.unstubAllEnvs();
  });
});
