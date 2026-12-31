import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Tabs, type Tab } from '../src/components/Tabs';

const details: Tab = { id: 'details', label: 'Details', content: 'The details' };
const reviews: Tab = { id: 'reviews', label: 'Reviews', content: 'Three reviews' };
const history: Tab = { id: 'history', label: 'History', content: <a href="/log">The log</a> };

describe('Tabs', () => {
  it('shows the first tab, and another one when it is clicked', async () => {
    const user = userEvent.setup();
    render(<Tabs label="Application" tabs={[details, reviews, history]} />);
    expect(screen.getByRole('tabpanel', { name: 'Details' })).toHaveTextContent('The details');

    await user.click(screen.getByRole('tab', { name: 'Reviews' }));

    expect(screen.getByRole('tab', { name: 'Reviews' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Reviews' })).toHaveTextContent('Three reviews');
    expect(screen.getByText('The details')).not.toBeVisible();
  });

  it('can start with another tab than the first', () => {
    render(<Tabs label="Application" tabs={[details, reviews, history]} startId="reviews" />);

    expect(screen.getByRole('tabpanel', { name: 'Reviews' })).toHaveTextContent('Three reviews');
  });

  it('switches with the arrow keys, Home and End, and goes round at the ends', async () => {
    const user = userEvent.setup();
    render(<Tabs label="Application" tabs={[details, reviews, history]} />);
    await user.tab();
    expect(screen.getByRole('tab', { name: 'Details' })).toHaveFocus();

    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'History' })).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Reviews' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Details' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('tabpanel', { name: 'History' })).toHaveTextContent('The log');
  });

  it('keeps what was typed behind one tab while another one is open', async () => {
    const user = userEvent.setup();
    const form: Tab = { id: 'form', label: 'Form', content: <input aria-label="Reason" /> };
    render(<Tabs label="Application" tabs={[form, history]} />);
    await user.type(screen.getByLabelText('Reason'), 'Out of scope');

    await user.click(screen.getByRole('tab', { name: 'History' }));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Form' }));

    expect(screen.getByRole('textbox')).toHaveValue('Out of scope');
  });

  it('is one stop for the Tab key, before its content', async () => {
    const user = userEvent.setup();
    render(<Tabs label="Application" tabs={[details, reviews]} />);

    await user.tab();
    await user.tab();

    expect(screen.getByRole('tabpanel')).toHaveFocus();
  });

  it('goes back to the first tab when the open one disappears', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Tabs label="Application" tabs={[details, reviews]} />);
    await user.click(screen.getByRole('tab', { name: 'Reviews' }));

    rerender(<Tabs label="Application" tabs={[details]} />);

    expect(screen.getByRole('tabpanel')).toHaveTextContent('The details');
  });
});
