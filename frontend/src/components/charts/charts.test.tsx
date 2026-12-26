import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BarList } from './BarList';
import { ColumnChart } from './ColumnChart';
import { DonutChart } from './DonutChart';
import { FunnelChart } from './FunnelChart';

const slices = [
  { key: 'a', label: 'Reçue', value: 3, color: 'red' },
  { key: 'b', label: 'Entretien', value: 1, color: 'blue' },
  { key: 'c', label: 'Acceptée', value: 0, color: 'green' },
];

describe('donut chart', () => {
  it('gives every number and share in the legend, and draws nothing for an empty part', () => {
    const { container } = render(<DonutChart slices={slices} unit="candidatures" />);
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((r) => r.textContent?.replace(/\s/g, ' '))).toEqual(['Reçue375 %', 'Entretien125 %', 'Acceptée00 %']);
    expect(container.querySelectorAll('.donut__slice')).toHaveLength(2);
  });

  it('shows the pointed part in the middle, then the total again', () => {
    const { container } = render(<DonutChart slices={slices} unit="candidatures" />);
    const center = container.querySelector('.donut__center') as HTMLElement;
    expect(center).toHaveTextContent('4candidatures');
    fireEvent.mouseEnter(container.querySelectorAll('.donut__slice')[1]);
    expect(center).toHaveTextContent('1Entretien');
    fireEvent.mouseLeave(container.querySelector('.donut') as HTMLElement);
    expect(center).toHaveTextContent('4candidatures');
  });

  it('has no share without data', () => {
    render(<DonutChart slices={slices.map((s) => ({ ...s, value: 0 }))} unit="candidatures" />);
    expect(screen.getAllByText('—')).toHaveLength(3);
  });
});

describe('column chart', () => {
  const show = (values: number[]) => render(<ColumnChart columns={values.map((value, i) => ({ key: String(i), label: `S${i}`, name: `Semaine ${i}`, value }))} />).container;
  const ticks = (el: HTMLElement) => [...el.querySelectorAll('.columns__line')].map((l) => l.textContent);

  it('uses round whole steps on its axis', () => {
    expect(ticks(show([0, 0]))).toEqual(['0', '1']);
    expect(ticks(show([1, 3]))).toEqual(['0', '1', '2', '3']);
    expect(ticks(show([12, 45]))).toEqual(['0', '20', '40', '60']);
  });

  it('names each period with its value', () => {
    show([2]);
    expect(screen.getByRole('listitem')).toHaveTextContent('Semaine 02');
  });
});

describe('bars and funnel', () => {
  it('sizes bars on the largest value and leaves zero empty', () => {
    const { container } = render(<BarList items={[{ key: 'x', label: 'X', value: 4 }, { key: 'y', label: 'Y', value: 1 }, { key: 'z', label: 'Z', value: 0 }]} />);
    expect([...container.querySelectorAll<HTMLElement>('.barlist__bar')].map((b) => b.style.width)).toEqual(['100%', '25%']);
  });

  it('gives the passage rate of each step but the first', () => {
    render(<FunnelChart stages={[{ key: 'a', label: 'Reçue', value: 8, rate: null }, { key: 'b', label: 'En revue', value: 0, rate: 0 }]} />);
    const [first, second] = screen.getAllByRole('listitem');
    expect(within(first).queryByText(/étape précédente/)).not.toBeInTheDocument();
    expect(second).toHaveTextContent(/0 % de l’étape précédente/);
  });
});
