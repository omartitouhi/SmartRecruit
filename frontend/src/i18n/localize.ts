import { translate } from './translate';

const TEXT_PROPS = ['title', 'placeholder', 'aria-label', 'aria-valuetext', 'aria-description', 'alt', 'label'];

type Props = Record<string, unknown>;

/** The links of react-router build their <a> without the runtime of the application: their text is translated on the way in. */
const isRouterLink = (type: unknown) => ['Link', 'NavLink'].includes((type as { displayName?: string } | null)?.displayName ?? '');

/**
 * Translates what an HTML element shows. Components are left alone: their texts end up in an element.
 * `translate="no"` keeps the content as written, for text typed by users that could be taken for a label.
 */
export function localize(type: unknown, props: Props, fragment: unknown): Props {
  if (!('smartrecruitTranslate' in globalThis) || (typeof type !== 'string' && type !== fragment && !isRouterLink(type))) return props;
  if (props.translate === 'no') return props;
  const next = { ...props };
  for (const name of TEXT_PROPS) {
    if (typeof next[name] === 'string') next[name] = translate(next[name]);
  }
  const { children } = next;
  if (typeof children === 'string') next.children = translate(children);
  else if (Array.isArray(children)) next.children = children.map((c: unknown) => (typeof c === 'string' ? translate(c) : c));
  return next;
}
