import { MAX_UPLOAD_BYTES } from '@heron/shared';
import { FileText, FileUp } from 'lucide-react';
import { useId, useState, type DragEvent } from 'react';
import { formatFileSize } from '../lib/files';
import { Field, type FieldProps } from './Field';
import styles from './FileDrop.module.css';
import { IconTile } from './IconTile';

const PDF_TYPE = 'application/pdf';

interface FileDropProps extends FieldProps {
  file: File | null;
  /** Called only with a PDF that isn't too large. */
  onChange: (file: File) => void;
}

/** Takes one PDF, chosen in the browser's dialog or dragged here. */
export function FileDrop({ file, onChange, error, ...field }: FileDropProps) {
  const detailId = useId();
  const [refusal, setRefusal] = useState<string>();
  const [isDragging, setIsDragging] = useState(false);

  function take(files: FileList | null) {
    const [chosen, ...others] = files ?? [];
    // Closing the browser's dialog without choosing changes nothing.
    if (!chosen) return;
    const problem = others.length > 0 ? 'Choose one PDF at a time.' : problemWith(chosen);
    setRefusal(problem);
    if (problem === undefined) onChange(chosen);
  }

  function handleDrop(event: DragEvent) {
    // The browser would otherwise leave the app and open the file.
    event.preventDefault();
    setIsDragging(false);
    take(event.dataTransfer.files);
  }

  return (
    <Field {...field} error={refusal ?? error} describedBy={detailId}>
      {(control) => (
        <div
          className={styles.zone}
          data-dragging={isDragging}
          onDragOver={(event) => {
            // The browser doesn't allow a drop here otherwise.
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
        >
          <input
            {...control}
            className={styles.input}
            type="file"
            accept={PDF_TYPE}
            onChange={({ target }) => {
              take(target.files);
              // Choosing the same file again, perhaps after changing it, then counts as a change.
              target.value = '';
            }}
          />
          <IconTile icon={file ? FileText : FileUp} tone={file ? 'red' : 'blue'} />
          <div className={styles.text} id={detailId}>
            <p className={styles.main}>{file ? file.name : 'Choose a PDF, or drop it here'}</p>
            <p className={styles.detail}>
              {file
                ? `${formatFileSize(file.size)}. Choose another PDF to replace it.`
                : `Up to ${formatFileSize(MAX_UPLOAD_BYTES)}`}
            </p>
          </div>
        </div>
      )}
    </Field>
  );
}

/** Why a file can't be uploaded. The API checks again, but only after the whole file was sent. */
function problemWith(file: File): string | undefined {
  if (file.type !== PDF_TYPE) return `"${file.name}" isn't a PDF.`;
  if (file.size === 0) return `"${file.name}" is empty.`;
  if (file.size > MAX_UPLOAD_BYTES) {
    return `"${file.name}" is larger than ${formatFileSize(MAX_UPLOAD_BYTES)}.`;
  }
  return undefined;
}
