import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ComboboxField, type ComboboxOption } from '../src/components/ComboboxField';
import { Dialog } from '../src/components/Dialog';

const lantern: ComboboxOption = { id: 1, label: 'Lantern Trust', detail: 'Charity' };
const hillside: ComboboxOption = { id: 2, label: 'Hillside School', detail: 'School' };
const larkspur: ComboboxOption = { id: 3, label: 'Larkspur Choir', detail: 'Community group' };
const ALL = [lantern, hillside, larkspur];

interface ApplicantFieldProps {
  initial?: ComboboxOption;
  onSearch?: (text: string) => void;
}

/** A field that finds applicants at once, as if the API had no delay. */
function ApplicantField({ initial, onSearch }: ApplicantFieldProps) {
  const [value, setValue] = useState(initial ?? null);
  const [options, setOptions] = useState(ALL);
  return (
    <>
      <ComboboxField
        label="Applicant"
        value={value}
        onChange={setValue}
        options={options}
        isLoading={false}
        onSearch={(text) => {
          onSearch?.(text);
          setOptions(ALL.filter(({ label }) => label.toLowerCase().includes(text.toLowerCase())));
        }}
      />
      <p>Chosen: {value?.label ?? 'nobody'}</p>
    </>
  );
}

const field = () => screen.getByRole('combobox', { name: 'Applicant' });

/** The option that Enter would choose, as a screen reader hears it. */
function activeOption(): string | null | undefined {
  const id = field().getAttribute('aria-activedescendant');
  return id === null ? undefined : document.getElementById(id)?.textContent;
}

describe('ComboboxField', () => {
  it('can start with a search, which the next letter replaces', async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();
    render(
      <ComboboxField
        label="Applicant"
        value={null}
        onChange={vi.fn()}
        initialSearch="Lantern"
        onSearch={onSearch}
        options={[lantern]}
        isLoading={false}
      />,
    );
    expect(field()).toHaveValue('');

    await user.click(field());
    expect(field()).toHaveValue('Lantern');
    expect(activeOption()).toBe('Lantern Trust Charity');
    expect(onSearch).not.toHaveBeenCalled();

    await user.keyboard('H');
    expect(field()).toHaveValue('H');
  });

  it('is used with the arrow keys and Enter, while focus stays in the field', async () => {
    const user = userEvent.setup();
    render(<ApplicantField />);
    await user.tab();
    expect(field()).toHaveAttribute('aria-expanded', 'false');

    await user.keyboard('{ArrowDown}');
    expect(field()).toHaveAttribute('aria-expanded', 'true');
    expect(activeOption()).toBe('Lantern Trust Charity');

    await user.keyboard('{ArrowDown}');
    expect(activeOption()).toBe('Hillside School School');
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(activeOption()).toBe('Larkspur Choir Community group');

    await user.keyboard('{Enter}');
    expect(screen.getByText('Chosen: Larkspur Choir')).toBeInTheDocument();
    expect(field()).toHaveValue('Larkspur Choir');
    expect(field()).toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('searches once typing stops, and only then lets Enter choose', async () => {
    const onSearch = vi.fn();
    const user = userEvent.setup();
    render(<ApplicantField onSearch={onSearch} />);

    await user.type(field(), 'hill{Enter}');
    expect(screen.getByText('Chosen: nobody')).toBeInTheDocument();

    expect(await screen.findByText('1 result')).toBeInTheDocument();
    expect(onSearch.mock.calls).toEqual([['hill']]);
    await user.keyboard('{Enter}');
    expect(screen.getByText('Chosen: Hillside School')).toBeInTheDocument();
  });

  it('does not search again when it only loses focus', async () => {
    const onSearch = vi.fn();
    const user = userEvent.setup();
    render(<ApplicantField onSearch={onSearch} />);
    await user.type(field(), 'hill');
    await screen.findByText('1 result');

    await user.tab();
    // Longer than the pause after which a search starts.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(onSearch.mock.calls).toEqual([['hill']]);

    await user.click(field());
    expect(onSearch).toHaveBeenLastCalledWith('');
    expect(await screen.findAllByRole('option')).toHaveLength(3);
  });

  it('starts at the chosen record, also when that arrives after opening', async () => {
    const user = userEvent.setup();
    const props = { label: 'Applicant', value: hillside, onChange: vi.fn(), onSearch: vi.fn() };
    const { rerender } = render(<ComboboxField {...props} options={[lantern]} isLoading />);
    await user.click(field());

    rerender(<ComboboxField {...props} options={ALL} isLoading={false} />);

    expect(activeOption()).toBe('Hillside School School');
  });

  it('says so when nothing matches', async () => {
    const user = userEvent.setup();
    render(<ApplicantField />);

    await user.type(field(), 'zzz');

    expect(await screen.findByText('Nothing matches "zzz"')).toBeInTheDocument();
  });

  it('chooses with the mouse', async () => {
    const user = userEvent.setup();
    render(<ApplicantField />);

    await user.click(field());
    await user.click(screen.getByRole('option', { name: /Hillside/ }));

    expect(screen.getByText('Chosen: Hillside School')).toBeInTheDocument();
  });

  it('keeps the earlier choice when it is left without choosing', async () => {
    const user = userEvent.setup();
    render(<ApplicantField initial={lantern} />);

    await user.type(field(), 'hill');
    await user.tab();
    await user.tab();

    expect(field()).toHaveValue('Lantern Trust');
  });

  it('can be cleared', async () => {
    const user = userEvent.setup();
    render(<ApplicantField initial={lantern} />);

    await user.click(screen.getByRole('button', { name: 'Clear applicant' }));

    expect(screen.getByText('Chosen: nobody')).toBeInTheDocument();
    expect(field()).toHaveFocus();
  });

  it('closes with Escape before the dialog around it does', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(
      <Dialog title="New application" onClose={onClose}>
        <ApplicantField />
      </Dialog>,
    );
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });
});
