import type { ApplicationDetail } from '@heron/shared';
import { documentAddress } from '../../api/applications';
import styles from './PdfViewer.module.css';

/** The uploaded PDF in the browser's own viewer, as wide as there is room for. */
export function PdfViewer({ application: { id, document } }: { application: ApplicationDetail }) {
  return (
    <iframe
      className={styles.viewer}
      // Fills the width, and leaves out the pane with small pictures of each page.
      src={`${documentAddress(id)}#view=FitH&navpanes=0`}
      title={`PDF: ${document.filename}`}
      // Where the PDF is hidden because the screen is too narrow, it isn't loaded either.
      loading="lazy"
    />
  );
}
