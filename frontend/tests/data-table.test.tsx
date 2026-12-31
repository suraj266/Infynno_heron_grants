import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { DataTable, type Column } from '../src/components/DataTable';
import { Pager } from '../src/components/Pager';

interface Round {
  id: number;
  name: string;
  budget: number;
}
type SortKey = 'budget' | 'name';

const spring: Round = { id: 1, name: 'Spring', budget: 50 };
const autumn: Round = { id: 2, name: 'Autumn', budget: 80 };

const columns: Column<Round, SortKey>[] = [
  { header: 'Round', cell: ({ name }) => name, sortKey: 'name' },
  { header: 'Budget', cell: ({ budget }) => `£${budget}`, sortKey: 'budget', align: 'end' },
  { header: 'State', cell: () => 'Open' },
];

function table(props: Partial<ComponentProps<typeof DataTable<Round, SortKey>>> = {}) {
  return (
    <MemoryRouter>
      <DataTable
        label="Rounds"
        columns={columns}
        rows={[spring, autumn]}
        rowKey={({ id }) => id}
        empty="No rounds yet"
        {...props}
      />
    </MemoryRouter>
  );
}

const heading = (name: string) => screen.getByRole('columnheader', { name });

describe('DataTable', () => {
  it('is a real table with a row for each record', () => {
    render(table());

    const [, first] = within(screen.getByRole('table', { name: 'Rounds' })).getAllByRole('row');
    expect(first).toHaveTextContent('Spring£50Open');
  });

  it('says what it is sorted by', () => {
    render(table({ sort: { key: 'budget', direction: 'desc' }, onSort: vi.fn() }));

    expect(heading('Budget')).toHaveAttribute('aria-sort', 'descending');
    expect(heading('Round')).not.toHaveAttribute('aria-sort');
  });

  it('asks for the highest first, and for the reverse when pressed again', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    const { rerender } = render(table({ sort: { key: 'name', direction: 'desc' }, onSort }));

    await user.click(screen.getByRole('button', { name: 'Budget' }));
    expect(onSort).toHaveBeenLastCalledWith({ key: 'budget', direction: 'desc' });

    rerender(table({ sort: { key: 'budget', direction: 'desc' }, onSort }));
    await user.click(screen.getByRole('button', { name: 'Budget' }));
    expect(onSort).toHaveBeenLastCalledWith({ key: 'budget', direction: 'asc' });
  });

  it('has a button only for columns that can be sorted by', () => {
    render(table({ onSort: vi.fn() }));

    expect(within(heading('State')).queryByRole('button')).not.toBeInTheDocument();
  });

  it('links each row to its page, once', () => {
    render(table({ rowLink: ({ id }) => `/rounds/${id}` }));

    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/rounds/1', '/rounds/2']);
  });

  it('tells waiting for the first rows from having none', () => {
    const { rerender } = render(table({ rows: undefined }));
    expect(screen.getByText('Loading')).toBeInTheDocument();
    expect(screen.queryByText('No rounds yet')).not.toBeInTheDocument();

    rerender(table({ rows: [] }));
    expect(screen.getByText('No rounds yet')).toBeInTheDocument();
  });

  it('keeps the old rows while new ones are on their way', () => {
    render(table({ isUpdating: true }));

    expect(screen.getByText('Spring').closest('tbody')).toHaveAttribute('aria-busy', 'true');
  });
});

describe('Pager', () => {
  it('ignores a button that leads nowhere', async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    render(<Pager total="80 rounds" onNext={onNext} />);

    expect(screen.getByRole('button', { name: 'Previous' })).toHaveAttribute('aria-disabled');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(onNext).toHaveBeenCalledOnce();
  });
});
