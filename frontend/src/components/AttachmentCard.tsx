import { ExternalLink, FileText } from 'lucide-react';
import { formatFileSize } from '../lib/files';
import styles from './AttachmentCard.module.css';
import { IconTile } from './IconTile';

interface AttachmentCardProps {
  filename: string;
  sizeBytes: number;
  /** Where the browser finds the file. */
  href: string;
}

/** An uploaded PDF, which opens in a new tab so that the page stays as it is. */
export function AttachmentCard({ filename, sizeBytes, href }: AttachmentCardProps) {
  return (
    <a className={styles.card} href={href} target="_blank" rel="noreferrer">
      <IconTile icon={FileText} tone="red" />
      <span className={styles.text}>
        <span className={styles.name} title={filename}>
          {filename}
        </span>{' '}
        <span className={styles.size}>
          PDF, {formatFileSize(sizeBytes)}
          <span className="visually-hidden">, opens in a new tab</span>
        </span>
      </span>
      <ExternalLink className={styles.sign} />
    </a>
  );
}
