import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SearchField } from '../src/components/SearchField';

/** A list that keeps what is searched for, as the filters in an address do. */
function List({ onSearch }: { onSearch: (text: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <>
      <SearchField
        label="Search applicants"
        value={value}
        onSearch={(text) => {
          onSearch(text);
          setValue(text);
        }}
      />
      <button type="button" onClick={() => setValue('from the address')}>
        Back
      </button>
    </>
  );
}

const field = () => screen.getByRole('searchbox', { name: 'Search applicants' });

describe('SearchField', () => {
  it('searches once, when typing stops', async () => {
    const onSearch = vi.fn();
    const user = userEvent.setup();
    render(<List onSearch={onSearch} />);

    await user.type(field(), 'choir');
    expect(onSearch).not.toHaveBeenCalled();

    await waitFor(() => expect(onSearch).toHaveBeenCalled());
    expect(onSearch.mock.calls).toEqual([['choir']]);
  });

  it('searches at once on Enter and when it is cleared', async () => {
    const onSearch = vi.fn();
    const user = userEvent.setup();
    render(<List onSearch={onSearch} />);

    await user.type(field(), 'choir{Enter}');
    expect(onSearch).toHaveBeenLastCalledWith('choir');

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onSearch).toHaveBeenLastCalledWith('');
    expect(field()).toHaveFocus();
  });

  it('follows a search that changes elsewhere', async () => {
    const user = userEvent.setup();
    render(<List onSearch={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Back' }));

    expect(field()).toHaveValue('from the address');
  });

  it('keeps an earlier search from here that the back button brings back', async () => {
    const onSearch = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <SearchField label="Search applicants" value="" onSearch={onSearch} />,
    );
    const show = (value: string) =>
      rerender(<SearchField label="Search applicants" value={value} onSearch={onSearch} />);
    await user.type(field(), 'choir{Enter}');
    show('choir');
    show('');
    expect(field()).toHaveValue('');

    show('choir');

    expect(field()).toHaveValue('choir');
    // Longer than the pause after which the field would search for something else.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(onSearch.mock.calls).toEqual([['choir']]);
  });
});
