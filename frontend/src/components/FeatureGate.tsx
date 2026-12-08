import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useFeatureFlag } from '../lib/featureFlags';

/** Sends the user home when the feature is switched off (BE-OPS-18); the backend refuses the calls too. */
export function FeatureGate({ flag, children }: { flag: string; children: ReactNode }) {
  return useFeatureFlag(flag) ? <>{children}</> : <Navigate to="/" replace />;
}
