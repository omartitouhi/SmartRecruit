import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAccount } from '../test/fixtures';
import { renderAt } from '../test/render';
import type { Account } from '../types';
import { LandingPage } from './LandingPage';

/** Observers created by useReveal, to fire them by hand. */
let observers: { notify: (entries: { target: Element; isIntersecting: boolean }[]) => void; seen: Set<Element>; disconnect: () => void }[];
let reducedMotion: boolean;

beforeEach(() => {
  observers = [];
  reducedMotion = false;
  vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      seen = new Set<Element>();
      notify: (entries: { target: Element; isIntersecting: boolean }[]) => void;
      constructor(callback: (entries: never) => void) {
        this.notify = (entries) => callback(entries as never);
        observers.push(this);
      }
      observe(el: Element) {
        this.seen.add(el);
      }
      unobserve(el: Element) {
        this.seen.delete(el);
      }
      disconnect = vi.fn();
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const show = (account: Account | null = null) => renderAt(<LandingPage />, { route: '/', account });

describe('landing page', () => {
  it('sends a visitor to the registration, with the recruiter role where it applies', () => {
    show();
    expect(screen.getByRole('link', { name: 'Déposer mon CV' })).toHaveAttribute('href', '/register');
    const publish = screen.getAllByRole('link', { name: 'Publier une offre' });
    expect(publish.map((a) => a.getAttribute('href'))).toEqual(['/register?role=recruiter', '/register?role=recruiter']);
    expect(screen.getByRole('link', { name: 'Créer un compte' })).toHaveAttribute('href', '/register');
  });

  it('sends a signed-in user to their space', () => {
    show(makeAccount('RECRUITER'));
    expect(screen.getAllByRole('link', { name: 'Aller à mon espace' }).map((a) => a.getAttribute('href'))).toEqual(['/recruiter', '/recruiter']);
    expect(screen.queryByRole('link', { name: 'Déposer mon CV' })).not.toBeInTheDocument();
  });

  it('recomputes the sample score when a missing skill is added, then removed', () => {
    show();
    const score = within(screen.getByRole('region', { name: 'Trois critères, chacun expliqué' }));
    expect(score.getByText('85,0')).toBeInTheDocument();
    fireEvent.click(score.getByRole('button', { name: '+ Kubernetes' }));
    expect(score.getByText('90,0')).toBeInTheDocument();
    fireEvent.click(score.getByRole('button', { name: '+ GraphQL' }));
    expect(score.getByText('95,0')).toBeInTheDocument();
    expect(score.getByText(/Ajouté : Kubernetes, GraphQL\./)).toBeInTheDocument();
    const added = score.getByRole('button', { name: 'Kubernetes' });
    expect(added).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(added);
    expect(score.getByText('90,0')).toBeInTheDocument();
  });
});

describe('scroll reveal (useReveal)', () => {
  const items = () => [...document.querySelectorAll<HTMLElement>('[data-reveal]')];

  it('hides the blocks until they are visible, one after the other, once', () => {
    const { unmount } = show();
    const [observer] = observers;
    const blocks = items();
    expect(blocks.every((el) => el.dataset.reveal === 'pending')).toBe(true);
    expect(observer.seen.size).toBe(blocks.length);
    const facts = [...document.querySelectorAll<HTMLElement>('.facts > div')];
    expect(facts.map((el) => el.style.getPropertyValue('--i'))).toEqual(['0', '1', '2']);

    act(() => observer.notify([{ target: facts[0], isIntersecting: true }, { target: facts[1], isIntersecting: false }]));
    expect(facts.map((el) => el.dataset.reveal)).toEqual(['shown', 'pending', 'pending']);
    expect(observer.seen.has(facts[0])).toBe(false);
    unmount();
    expect(observer.disconnect).toHaveBeenCalled();
  });

  it('leaves everything visible with « réduire les animations »', () => {
    reducedMotion = true;
    show();
    expect(observers).toHaveLength(0);
    expect(items().some((el) => el.dataset.reveal === 'pending')).toBe(false);
  });

  it('leaves everything visible in a browser without IntersectionObserver', () => {
    Reflect.deleteProperty(window, 'IntersectionObserver');
    show();
    expect(items().some((el) => el.dataset.reveal === 'pending')).toBe(false);
  });
});
