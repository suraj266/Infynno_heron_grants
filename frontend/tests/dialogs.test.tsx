import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/errors';
import { ConfirmDialog } from '../src/components/ConfirmDialog';
import { Dialog } from '../src/components/Dialog';
import { Drawer } from '../src/components/Drawer';
import { ToastProvider } from '../src/components/ToastProvider';
import { useToast } from '../src/components/toastContext';

/** A page with a button that opens something on top of it. */
function Opener({ children }: { children: (close: () => void) => ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)}>
        Open
      </button>
      {isOpen && children(() => setIsOpen(false))}
    </>
  );
}

async function openFrom(content: (close: () => void) => ReactNode) {
  const user = userEvent.setup();
  render(<Opener>{content}</Opener>);
  await user.click(screen.getByRole('button', { name: 'Open' }));
  return { user, opener: screen.getByRole('button', { name: 'Open' }) };
}

/** A drawer that doesn't close before it has asked. */
function DrawerThatAsks() {
  const [isAsking, setIsAsking] = useState(false);
  return (
    <Drawer title="Reading buddies" onClose={() => setIsAsking(true)}>
      {isAsking && (
        <Dialog title="Discard your changes?" onClose={() => setIsAsking(false)}>
          They aren&apos;t saved yet.
        </Dialog>
      )}
    </Drawer>
  );
}

describe('Drawer', () => {
  const application = (close: () => void) => (
    <Drawer title="Reading buddies" onClose={close}>
      <label>
        Reason <input />
      </label>
    </Drawer>
  );

  it('is named by its title, where focus starts', async () => {
    await openFrom(application);

    expect(screen.getByRole('dialog', { name: 'Reading buddies' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Reading buddies' })).toHaveFocus();
  });

  it('closes with its button, and gives focus back', async () => {
    const { user, opener } = await openFrom(application);

    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('closes with Escape, and gives focus back', async () => {
    const { user, opener } = await openFrom(application);

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('stays open while a question on top of it is asked and answered', async () => {
    const { user } = await openFrom(() => <DrawerThatAsks />);

    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Discard your changes?' })).toBeInTheDocument();

    // Only for the question. The browser would close both with one press.
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Reading buddies');
    expect(screen.getByRole('dialog')).toHaveAttribute('open');
  });

  it('closes with a click beside it, but not when text is selected up to there', async () => {
    const { user } = await openFrom(application);
    // The area around a modal dialog belongs to the element itself.
    const drawer = screen.getByRole('dialog');

    fireEvent.mouseDown(screen.getByLabelText('Reason'));
    fireEvent.mouseUp(drawer);
    fireEvent.click(drawer);
    expect(drawer).toBeInTheDocument();

    await user.click(drawer);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('stays open during development, when React runs its effects twice', async () => {
    const onClose = vi.fn();
    render(
      <StrictMode>
        <Drawer title="Reading buddies" onClose={onClose}>
          Details
        </Drawer>
      </StrictMode>,
    );

    // The `close` event of the first run arrives only now.
    await Promise.resolve();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Dialog', () => {
  it('starts at the first field, so that people can type at once', async () => {
    const { user } = await openFrom((close) => (
      <Dialog title="Add a round" onClose={close}>
        <label>
          Name <input />
        </label>
      </Dialog>
    ));

    await user.keyboard('Spring');
    expect(screen.getByLabelText('Name')).toHaveValue('Spring');
  });
});

describe('ConfirmDialog', () => {
  const deactivate = (onConfirm: () => Promise<unknown>) => (close: () => void) => (
    <ConfirmDialog
      title="Deactivate Priya Nair?"
      confirmLabel="Deactivate"
      busyLabel="Deactivating"
      onConfirm={onConfirm}
      onClose={close}
    >
      She is signed out at once.
    </ConfirmDialog>
  );

  it('sends one request, and closes when it is done', async () => {
    const answer = Promise.withResolvers<undefined>();
    const onConfirm = vi.fn(() => answer.promise);
    const { user } = await openFrom(deactivate(onConfirm));

    await user.click(screen.getByRole('button', { name: 'Deactivate' }));
    await user.click(screen.getByRole('button', { name: 'Deactivating' }));
    expect(onConfirm).toHaveBeenCalledOnce();

    // A refusal would have no place to be shown.
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    answer.resolve(undefined);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('stays open and says why when the API refuses', async () => {
    const refusal = new ApiError({
      status: 409,
      code: 'conflict',
      message: 'She is the only Admin.',
    });
    const { user } = await openFrom(deactivate(() => Promise.reject(refusal)));

    await user.click(screen.getByRole('button', { name: 'Deactivate' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('She is the only Admin.');
    expect(screen.getByRole('button', { name: 'Deactivate' })).toBeInTheDocument();
  });

  it('does nothing when cancelled', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    const { user } = await openFrom(deactivate(onConfirm));

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('a toast', () => {
  function Save({ onSaved }: { onSaved?: () => void }) {
    const showToast = useToast();
    return (
      <button
        type="button"
        onClick={() => {
          showToast('Round saved.');
          onSaved?.();
        }}
      >
        Save
      </button>
    );
  }

  it('is announced, and goes away by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(
      <ToastProvider>
        <Save />
      </ToastProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('status')).toHaveTextContent('Round saved.');

    await vi.advanceTimersByTimeAsync(6_000);
    await waitFor(() => expect(screen.getByRole('status')).toBeEmptyDOMElement());
  });

  it('appears inside an open dialog, which hides the rest of the page', async () => {
    const { user } = await openFrom((close) => (
      <ToastProvider>
        <Dialog title="Round" onClose={close}>
          <Save />
        </Dialog>
      </ToastProvider>
    ));

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(within(screen.getByRole('dialog')).getByText('Round saved.')).toBeInTheDocument();
    expect(screen.getAllByText('Round saved.')).toHaveLength(1);
  });

  it('is still there when the dialog closes at the same moment', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <Opener>
          {(close) => (
            <Dialog title="Round" onClose={close}>
              <Save onSaved={close} />
            </Dialog>
          )}
        </Opener>
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Open' }));

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Round saved.')).toBeInTheDocument();
  });
});
