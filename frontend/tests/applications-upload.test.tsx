import { MAX_UPLOAD_BYTES, type Round } from '@heron/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { anUnreadApplication, springRound, winterRound } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { officer } from './support/users';

const pdf = new File(['%PDF-1.7'], 'harbour.pdf', { type: 'application/pdf' });

async function openUpload(rounds: Round[] = [springRound, winterRound]) {
  const api = startFakeApi(officer);
  api.on('GET /api/rounds', () => ok(rounds));
  const app = renderApp('/applications?state=submitted');
  await app.user.click(await screen.findByRole('link', { name: 'Upload application' }));
  await screen.findByRole('dialog', { name: 'Upload application' });
  return { api, ...app };
}

describe('Uploading an application', () => {
  it('sends the PDF, and then shows the new application', async () => {
    const { api, user, currentPath } = await openUpload();
    api.on('POST /api/applications', () => ok(anUnreadApplication({ id: 40 })));
    api.on('GET /api/applications/40', () => ok(anUnreadApplication({ id: 40 })));
    // The only open round is chosen already.
    expect(await screen.findByLabelText('Round', { selector: 'dialog *' })).toHaveDisplayValue(
      'Spring 2027',
    );

    await user.upload(screen.getByLabelText('Application form'), pdf);
    await user.click(screen.getByRole('button', { name: 'Upload' }));

    expect(await screen.findByText('Application uploaded.')).toBeInTheDocument();
    expect(await screen.findByRole('dialog', { name: 'harbour.pdf' })).toBeInTheDocument();
    expect(currentPath()).toBe('/applications/40?state=submitted');
    const [form] = api.received('POST /api/applications');
    expect(form).toBeInstanceOf(FormData);
    if (form instanceof FormData) {
      expect(form.get('roundId')).toBe('3');
      expect(form.get('file')).toHaveProperty('name', 'harbour.pdf');
    }
  });

  it('stays open until the API has answered, so that a refusal can be read', async () => {
    const { api, user, currentPath } = await openUpload();
    const answer = Promise.withResolvers<Response>();
    api.on('POST /api/applications', () => answer.promise);

    await user.upload(await screen.findByLabelText('Application form'), pdf);
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /Discard/ })).not.toBeInTheDocument();
    answer.resolve(refusal(415, "This file isn't a PDF", { code: 'not_a_pdf' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("This file isn't a PDF");
    expect(currentPath()).toBe('/applications/upload?state=submitted');
  });

  it('leaves people where they are when they went back in the meantime', async () => {
    const { api, user, currentPath, goBack } = await openUpload();
    const answer = Promise.withResolvers<Response>();
    api.on('POST /api/applications', () => answer.promise);

    await user.upload(await screen.findByLabelText('Application form'), pdf);
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    await goBack();
    await user.click(await screen.findByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    answer.resolve(ok(anUnreadApplication({ id: 40 })));

    expect(await screen.findByText('Application uploaded.')).toBeInTheDocument();
    expect(currentPath()).toBe('/applications?state=submitted');
  });

  it('warns that an application for a closed round will be late', async () => {
    const { user } = await openUpload();

    await user.selectOptions(
      await screen.findByLabelText('Round', { selector: 'dialog *' }),
      'Winter 2026',
    );

    expect(
      screen.getByText(/This round closed on 18 Dec 2026, 17:00 \(Europe\/London\)/),
    ).toHaveTextContent('marked as late');
  });

  it('asks for what is missing', async () => {
    const autumnRound = { ...springRound, id: 4, name: 'Autumn 2027' };
    const { api, user } = await openUpload([autumnRound, springRound]);

    await user.click(await screen.findByRole('button', { name: 'Upload' }));

    const round = screen.getByLabelText('Round', { selector: 'dialog *' });
    expect(round).toHaveAccessibleDescription('Choose a round');
    expect(round).toHaveFocus();
    expect(screen.getByLabelText('Application form')).toHaveAccessibleDescription(/Choose a PDF/);
    expect(api.received('POST /api/applications')).toEqual([]);
  });

  it('refuses another kind of file, and one that is too large', async () => {
    const { user } = await openUpload();
    const field = await screen.findByLabelText('Application form');
    // Chooses the file even though the browser's own dialog wouldn't offer it.
    const anyFile = userEvent.setup({ applyAccept: false });

    await anyFile.upload(field, new File(['Dear all'], 'letter.docx', { type: 'text/plain' }));
    expect(field).toHaveAccessibleDescription(/"letter.docx" isn't a PDF/);

    const scan = new File(['%PDF'], 'scan.pdf', { type: 'application/pdf' });
    Object.defineProperty(scan, 'size', { value: MAX_UPLOAD_BYTES + 1 });
    await user.upload(field, scan);
    expect(field).toHaveAccessibleDescription(/"scan.pdf" is larger than 10 MB/);
  });

  it('shows why the API refused a file, and keeps the choices', async () => {
    const { api, user } = await openUpload();
    api.on('POST /api/applications', () =>
      refusal(415, "This file isn't a PDF", { code: 'not_a_pdf' }),
    );

    await user.upload(await screen.findByLabelText('Application form'), pdf);
    await user.click(screen.getByRole('button', { name: 'Upload' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("This file isn't a PDF");
    expect(screen.getByText('harbour.pdf')).toBeInTheDocument();
  });

  it('says what has to happen first when there are no rounds', async () => {
    await openUpload([]);

    expect(await screen.findByText(/An Admin can add one/)).toBeInTheDocument();
  });
});
