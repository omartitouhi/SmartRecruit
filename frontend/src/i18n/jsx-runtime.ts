import * as runtime from 'react/jsx-runtime';
import { localize } from './localize';

/** JSX runtime of the application (FE-UI-01, see vite.config.ts): React's, with the displayed texts translated. */
export const Fragment = runtime.Fragment;

type Jsx = typeof runtime.jsx;

export const jsx: Jsx = (type, props, key) => runtime.jsx(type, localize(type, props as Record<string, unknown>, Fragment), key);
export const jsxs: Jsx = (type, props, key) => runtime.jsxs(type, localize(type, props as Record<string, unknown>, Fragment), key);
