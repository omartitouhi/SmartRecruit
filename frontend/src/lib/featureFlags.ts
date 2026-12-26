import { useEffect, useState } from 'react';
import { apiClient, USE_MOCKS } from '../api/client';
import { mockFlags } from '../api/mock/control';

/** Flags served by the gateway (BE-OPS-18). A flag the gateway does not list, or an unreachable gateway, means enabled. */
let cached: Promise<Record<string, boolean>> | undefined;

export function loadFeatureFlags(): Promise<Record<string, boolean>> {
  if (USE_MOCKS) return Promise.resolve(mockFlags());
  cached ??= apiClient
    .get<{ flags: Record<string, boolean> }>('/flags')
    .then((r) => r.data?.flags ?? {})
    .catch(() => ({}));
  return cached;
}

/** After an admin switched a feature: the next page asks the gateway again. */
export function forgetFeatureFlags() {
  cached = undefined;
}

export function isEnabled(flags: Record<string, boolean>, flag: string): boolean {
  return flags[flag] !== false;
}

/** true until the gateway says the flag is off, so a slow answer never flashes the feature away. */
export function useFeatureFlag(flag: string): boolean {
  const [enabled, setEnabled] = useState(true);
  useEffect(() => {
    let current = true;
    void loadFeatureFlags().then((flags) => {
      if (current) setEnabled(isEnabled(flags, flag));
    });
    return () => {
      current = false;
    };
  }, [flag]);
  return enabled;
}
