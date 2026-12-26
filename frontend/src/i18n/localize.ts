import { translate } from './translate';

const TEXT_PROPS = ['title', 'placeholder', 'aria-label', 'aria-valuetext', 'aria-description', 'alt', 'label'];

type Props = Record<string, unknown>;

/** The links of react-router build their <a> without the runtime of the application: their text is translated on the way in. */
const isRouterLink = (type: unknown) => ['Link', 'NavLink'].includes((type as { displayName?: string } | null)?.displayName ?? '');

/** A component passes its own children on as a list inside the list. */
function localizeChildren(children: unknown): unknown {
  if (typeof children === 'string') return translate(children);
  return Array.isArray(children) ? children.map(localizeChildren) : children;
}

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
  if (typeof children === 'string' || Array.isArray(children)) next.children = localizeChildren(children);
  return next;
}
