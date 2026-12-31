import { MAX_UPLOAD_BYTES } from '@heron/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { FileDrop } from '../src/components/FileDrop';
import { formatFileSize } from '../src/lib/files';

const pdf = new File(['%PDF-'], 'application.pdf', { type: 'application/pdf' });

/** A file of a given size, without filling the memory with it. */
function fileOf(size: number, name = 'large.pdf', type = 'application/pdf'): File {
  const file = new File([], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

function UploadField() {
  const [file, setFile] = useState<File | null>(null);
  return <FileDrop label="Application" file={file} onChange={setFile} />;
}

const drop = (...files: File[]) =>
  fireEvent.drop(screen.getByLabelText('Application'), { dataTransfer: { files } });

describe('FileDrop', () => {
  it('takes a PDF that is chosen', async () => {
    const user = userEvent.setup();
    render(<UploadField />);

    await user.upload(screen.getByLabelText('Application'), pdf);

    expect(screen.getByText('application.pdf')).toBeInTheDocument();
    expect(screen.getByLabelText('Application')).toHaveAccessibleDescription(/^application.pdf/);
  });

  it('takes a PDF that is dropped, of up to the largest size', () => {
    render(<UploadField />);

    drop(fileOf(MAX_UPLOAD_BYTES));

    expect(screen.getByText('large.pdf')).toBeInTheDocument();
  });

  it.each([
    ['another type', [fileOf(10, 'notes.txt', 'text/plain')], '"notes.txt" isn\'t a PDF.'],
    [
      'a file that is too large',
      [fileOf(MAX_UPLOAD_BYTES + 1)],
      '"large.pdf" is larger than 10 MB.',
    ],
    ['an empty file', [fileOf(0)], '"large.pdf" is empty.'],
    ['two files', [pdf, pdf], 'Choose one PDF at a time.'],
  ])('refuses %s, and says why', (_, files, message) => {
    render(<UploadField />);

    drop(...files);

    expect(screen.getByLabelText('Application')).toBeInvalid();
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByText('Choose a PDF, or drop it here')).toBeInTheDocument();
  });

  it('keeps the earlier file after a refusal, and forgets the refusal after a good one', () => {
    render(<UploadField />);
    drop(pdf);

    drop(fileOf(0));
    expect(screen.getByText('application.pdf')).toBeInTheDocument();
    expect(screen.getByText('"large.pdf" is empty.')).toBeInTheDocument();

    drop(pdf);
    expect(screen.queryByText('"large.pdf" is empty.')).not.toBeInTheDocument();
  });
});

describe('formatFileSize', () => {
  it.each([
    [1, '1 byte'],
    [900, '900 bytes'],
    [2_048, '2 KB'],
    // Just below 1 MB
    [1_048_575, '1 MB'],
    [1_234_567, '1.2 MB'],
    [10_485_760, '10 MB'],
  ])('shows %i bytes as "%s"', (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected);
  });
});
