import * as runtime from 'react/jsx-dev-runtime';
import { localize } from './localize';

/** Development twin of jsx-runtime.ts. */
export const Fragment = runtime.Fragment;

export const jsxDEV: typeof runtime.jsxDEV = (type, props, ...rest) =>
  runtime.jsxDEV(type, localize(type, props as Record<string, unknown>, Fragment), ...rest);
