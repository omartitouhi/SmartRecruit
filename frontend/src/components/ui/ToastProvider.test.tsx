import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToast } from './toast';
import { ToastProvider } from './ToastProvider';

function Trigger() {
  const notify = useToast();
  return <button onClick={() => notify('Saved')}>notify</button>;
}

describe('toasts', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('removes a message after a few seconds', () => {
    render(<ToastProvider><Trigger /></ToastProvider>);
    fireEvent.click(screen.getByText('notify'));
    expect(screen.getByText('Saved')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(3600));
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });

  it('leaves no timer behind once unmounted', () => {
    const { unmount } = render(<ToastProvider><Trigger /></ToastProvider>);
    fireEvent.click(screen.getByText('notify'));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
