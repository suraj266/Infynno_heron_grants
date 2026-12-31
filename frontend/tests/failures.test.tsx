import type { FailureCounts, ProcessingFailure } from '@heron/shared';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer } from './support/users';

const startedAt = '2026-12-30T09:00:00.000Z';
const scan: ProcessingFailure = {
  kind: 'pdf',
  id: 31,
  startedAt,
  error: 'This PDF is only a picture',
  application: { id: 31, name: 'scan.pdf' },
};
const failures: ProcessingFailure[] = [
  scan,
  {
    kind: 'email',
    id: 7,
    startedAt,
    error: 'Mailbox not found',
    type: 'review_needed',
    recipient: { id: 2, name: 'Priya Shah' },
    application: { id: 12, name: 'Reading buddies' },
    applicant: null,
  },
  {
    kind: 'webhook',
    id: 8,
    startedAt,
    error: 'It answered with status 500',
    event: 'application.awarded',
    url: 'https://finance.example/hooks',
    application: { id: 12, name: 'Reading buddies' },
  },
  { kind: 'export', id: 9, startedAt, error: null, requestedBy: { id: 4, name: 'Tom Whitfield' } },
];
const counts: FailureCounts = { pdf: 1, email: 1, webhook: 1, export: 1 };

function startFailuresApi(known = failures) {
  const api = startFakeApi(admin);
  api.on('GET /api/failures/counts', () => ok(counts));
  api.on('GET /api/failures', (_body, query) =>
    ok({ items: known.filter(({ kind }) => kind === query.get('kind')), nextCursor: null }),
  );
  return api;
}

/** The only row of the table that is open, without the line of headings. */
async function onlyRow(tableName: string) {
  const table = await screen.findByRole('table', { name: tableName });
  await within(table).findByRole('button', { name: /^Run again/ });
  return within(table).getAllByRole('row')[1];
}

describe('the page of failures', () => {
  it('shows one kind at a time, with how many there are of each', async () => {
    startFailuresApi();
    const { user } = renderApp('/failures');

    const pdf = await onlyRow('PDFs that failed');
    expect(pdf).toHaveTextContent('scan.pdfApplication 31This PDF is only a picture');
    expect(screen.getByRole('link', { name: 'scan.pdf' })).toHaveAttribute(
      'href',
      '/applications/31',
    );
    expect(await screen.findByRole('link', { name: 'PDFs (1)' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await user.click(screen.getByRole('link', { name: 'Emails (1)' }));
    expect(await onlyRow('Emails that failed')).toHaveTextContent(
      'To Priya ShahA review is needed: Reading buddiesMailbox not found',
    );
    await user.click(screen.getByRole('link', { name: 'Webhooks (1)' }));
    expect(await onlyRow('Webhooks that failed')).toHaveTextContent(
      'Reading buddiesGrant awarded, to https://finance.example/hooksIt answered with status 500',
    );
    await user.click(screen.getByRole('link', { name: 'Exports (1)' }));
    expect(await onlyRow('Exports that failed')).toHaveTextContent(
      'Export 9For Tom WhitfieldA technical problem.',
    );
  });

  it('runs one again, and takes it off the list', async () => {
    const known = [scan];
    const api = startFailuresApi(known);
    api.on('POST /api/failures/pdf/31/retry', () => {
      known.pop();
      return new Response(null, { status: 204 });
    });
    const { user } = renderApp('/failures');

    await user.click(await screen.findByRole('button', { name: 'Run again scan.pdf' }));

    expect(await screen.findByText('It will run again in a moment.')).toBeInTheDocument();
    expect(await screen.findByText('Nothing here needs you.')).toBeInTheDocument();
    // The button is gone, so focus has to go somewhere else than the top of the page.
    expect(screen.getByRole('group', { name: 'PDFs' })).toHaveFocus();
  });

  it('says why something cannot run again', async () => {
    const api = startFailuresApi();
    api.on('POST /api/failures/export/9/retry', () => refusal(409, 'They may not export any more'));
    const { user } = renderApp('/failures?kind=export');

    await user.click(await screen.findByRole('button', { name: 'Run again Export 9' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('They may not export any more');
  });

  it('is only for people with the permission', async () => {
    startFakeApi(officer);
    renderApp('/failures');

    expect(await screen.findByText("You can't open this page")).toBeInTheDocument();
  });
});
