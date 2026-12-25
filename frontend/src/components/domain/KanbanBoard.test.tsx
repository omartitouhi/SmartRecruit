import { createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { makeApplication } from '../../test/fixtures';
import { placesOf, standardPipeline } from '../../lib/pipeline';
import { KanbanBoard } from './KanbanBoard';

const places = placesOf(standardPipeline());

const items = [
  { application: makeApplication({ id: 'r', status: 'RECEIVED' }), name: 'Rania' },
  { application: makeApplication({ id: 'i', status: 'INTERVIEW' }), name: 'Ilyes' },
  { application: makeApplication({ id: 'a', status: 'ACCEPTED' }), name: 'Amel' },
  { application: makeApplication({ id: 'w', status: 'WITHDRAWN' }), name: 'Walid' },
];

function show() {
  const onMove = vi.fn();
  const onSelect = vi.fn();
  render(<KanbanBoard items={items} places={places} onMove={onMove} onSelect={onSelect} renderCard={(item) => item.name} />);
  return { onMove, onSelect };
}

const column = (title: RegExp) => screen.getByRole('heading', { name: title }).closest('section') as HTMLElement;

/** jsdom has no DataTransfer: a minimal store is enough for the board. */
function dataTransfer() {
  const data = new Map<string, string>();
  return { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? '', dropEffect: 'none', effectAllowed: 'all' };
}

function drop(target: HTMLElement, transfer: ReturnType<typeof dataTransfer>) {
  const over = createEvent.dragOver(target);
  Object.defineProperty(over, 'dataTransfer', { value: transfer });
  fireEvent(target, over);
  const dropped = createEvent.drop(target);
  Object.defineProperty(dropped, 'dataTransfer', { value: transfer });
  fireEvent(target, dropped);
}

describe('Kanban pipeline', () => {
  it('shows one column per status with its count, without withdrawn applications', () => {
    show();
    expect(within(column(/^Reçue/)).getByText('Rania')).toBeInTheDocument();
    expect(within(column(/^Acceptée/)).getByText('Amel')).toBeInTheDocument();
    expect(screen.queryByText('Walid')).not.toBeInTheDocument();
    expect(within(column(/^En revue/)).getByText('Aucune candidature')).toBeInTheDocument();
  });

  it('offers only the usual moves as buttons, and nothing once decided', async () => {
    const user = userEvent.setup();
    const { onMove } = show();
    const received = within(column(/^Reçue/));
    expect(received.getByRole('button', { name: 'Passer en revue' })).toBeInTheDocument();
    expect(received.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument();
    const interview = within(column(/^Entretien/));
    expect(interview.getByRole('button', { name: 'Accepter' })).toBeInTheDocument();
    expect(interview.getByRole('button', { name: 'Ne pas retenir' })).toBeInTheDocument();
    expect(within(column(/^Acceptée/)).queryAllByRole('button')).toHaveLength(1); // the card itself
    await user.click(interview.getByRole('button', { name: 'Ne pas retenir' }));
    expect(onMove).toHaveBeenCalledWith('i', expect.objectContaining({ status: 'REJECTED' }));
  });

  it('accepts a drop on an allowed column and explains why a forbidden one is refused', () => {
    const { onMove } = show();
    const card = screen.getByText('Rania').closest('li') as HTMLElement;
    const transfer = dataTransfer();
    const start = createEvent.dragStart(card);
    Object.defineProperty(start, 'dataTransfer', { value: transfer });
    fireEvent(card, start);

    drop(column(/^Acceptée/), transfer);
    expect(onMove).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Une candidature « Reçue » ne peut pas passer à « Acceptée ». Étapes possibles : « En revue », « Entretien », « Non retenue ».',
    );

    fireEvent(card, start);
    drop(column(/^En revue/), transfer);
    expect(onMove).toHaveBeenCalledWith('r', expect.objectContaining({ status: 'IN_REVIEW' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('has one column per stage of the offer, and moves between stages of the same status', async () => {
    const user = userEvent.setup();
    const onMove = vi.fn();
    const stage = (id: string, name: string, phase: 'IN_REVIEW' | 'INTERVIEW') => ({ id, name, phase, criteria: [], interviewers: [] });
    const custom = placesOf({ source: 'JOB', stages: [stage('s1', 'Tri', 'IN_REVIEW'), stage('s2', 'Technique', 'INTERVIEW'), stage('s3', 'Direction', 'INTERVIEW')] });
    render(<KanbanBoard items={items} places={custom} onMove={onMove} onSelect={vi.fn()} renderCard={(item) => item.name} />);
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Reçue1', 'Tri0', 'Technique1', 'Direction0', 'Acceptée1', 'Non retenue0']);
    await user.click(within(column(/^Technique/)).getByRole('button', { name: 'Passer à « Direction »' }));
    expect(onMove).toHaveBeenCalledWith('i', expect.objectContaining({ status: 'INTERVIEW', stageId: 's3' }));
  });

  it('opens a card on click', async () => {
    const user = userEvent.setup();
    const { onSelect } = show();
    await user.click(screen.getByRole('button', { name: 'Ilyes' }));
    expect(onSelect).toHaveBeenCalledWith('i');
  });
});
