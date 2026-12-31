import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './Button';
import styles from './Pager.module.css';

interface PagerProps {
  /** How many there are in all, such as "10,000+ applications". */
  total?: string;
  /** Left out on the first page. */
  onPrevious?: () => void;
  /** Left out on the last page. */
  onNext?: () => void;
}

/**
 * Moves through a long list one page at a time. There are no page numbers, because the API pages
 * by position (docs/decisions/016-lists-and-paging.md).
 */
export function Pager({ total, onPrevious, onNext }: PagerProps) {
  return (
    <nav className={styles.pager} aria-label="Pages">
      <p className={styles.total}>{total}</p>
      <div className={styles.buttons}>
        <Button
          variant="secondary"
          size="small"
          icon={ChevronLeft}
          isDisabled={!onPrevious}
          onClick={onPrevious}
        >
          Previous
        </Button>
        <Button variant="secondary" size="small" isDisabled={!onNext} onClick={onNext}>
          Next
          <ChevronRight />
        </Button>
      </div>
    </nav>
  );
}
