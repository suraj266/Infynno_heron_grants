import type { ApplicationDetail } from '@heron/shared';
import { documentAddress } from '../../api/applications';
import { AttachmentCard } from '../../components/AttachmentCard';
import styles from './DocumentTab.module.css';
import { PdfViewer } from './PdfViewer';

/** The PDF as it was uploaded, to read here or in a tab of its own. */
export function DocumentTab({ application }: { application: ApplicationDetail }) {
  return (
    <div className={styles.tab}>
      <AttachmentCard {...application.document} href={documentAddress(application.id)} />
      <div className={styles.viewer}>
        <PdfViewer application={application} />
      </div>
    </div>
  );
}
