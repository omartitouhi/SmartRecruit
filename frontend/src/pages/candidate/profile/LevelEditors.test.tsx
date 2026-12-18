import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LanguagesEditor, LevelGauge, SkillLevelsEditor } from './LevelEditors';

describe('LevelGauge', () => {
  it('fills one step per level and stays empty while the level is to be confirmed', () => {
    const { rerender } = render(<LevelGauge level="EXPERT" />);
    expect(screen.getByRole('meter', { name: 'Niveau expert' })).toHaveAttribute('aria-valuenow', '4');
    rerender(<LevelGauge level={null} />);
    expect(screen.getByRole('meter', { name: 'Niveau à confirmer' })).toHaveAttribute('aria-valuenow', '0');
  });
});

describe('SkillLevelsEditor', () => {
  it('ignores duplicates, caps the list, clears the years and counts the levels to confirm', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const values = [{ name: 'Java', level: null, years: 3 }];
    const { rerender } = render(<SkillLevelsEditor values={values} onChange={onChange} max={2} />);
    expect(screen.getByText(/1 niveau à confirmer/)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Nouvelle compétence'), 'java,');
    expect(onChange).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Nouvelle compétence'), 'Go{Enter}');
    expect(onChange).toHaveBeenLastCalledWith([values[0], { name: 'Go', level: null, years: null }]);

    await user.clear(screen.getByLabelText('Années de pratique de Java'));
    expect(onChange).toHaveBeenLastCalledWith([{ name: 'Java', level: null, years: null }]);

    rerender(<SkillLevelsEditor values={[...values, values[0]].map((v, i) => ({ ...v, name: `S${i}` }))} onChange={onChange} max={2} error="Trop" />);
    expect(screen.getByLabelText('Nouvelle compétence')).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Trop');
  });
});

describe('LanguagesEditor', () => {
  it('adds a language with its level, changes and removes one', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<LanguagesEditor values={[{ language: 'Arabe', level: null }]} onChange={onChange} />);
    await user.selectOptions(screen.getByLabelText('Niveau de Arabe'), 'NATIVE');
    expect(onChange).toHaveBeenLastCalledWith([{ language: 'Arabe', level: 'NATIVE' }]);
    expect(screen.getAllByRole('option', { name: 'C1 · Autonome' })).toHaveLength(2);
    await user.type(screen.getByLabelText('Nouvelle langue'), 'arabe,');
    expect(onChange).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Retirer Arabe' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});
