import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import styles from './Tabs.module.css';

/** One tab and what is behind it. */
export interface Tab {
  id: string;
  label: string;
  content: ReactNode;
}

interface TabsProps {
  /** What the tabs are about, for screen readers. */
  label: string;
  tabs: readonly Tab[];
  /** The tab that is open at first, if it isn't the first one. */
  startId?: string;
}

/**
 * Parts of a page of which one is shown at a time.
 *
 * Follows the ARIA tabs pattern: Tab goes to the current tab and then into its content, and the
 * arrow keys, Home and End switch between the tabs.
 */
export function Tabs({ label, tabs, startId }: TabsProps) {
  const baseId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const [chosenId, setChosenId] = useState(startId ?? tabs[0]?.id);
  // What was open before stays on the page, only hidden. A form in it then keeps what was typed
  // while someone looks something up behind another tab.
  const [earlierIds, setEarlierIds] = useState<ReadonlySet<string>>(new Set());
  // A tab can go away while it is open, for example when the last item behind it does.
  const position = Math.max(
    tabs.findIndex(({ id }) => id === chosenId),
    0,
  );
  const current = tabs[position];
  if (!current) return null;

  const tabId = (id: string) => `${baseId}-tab-${id}`;
  const panelId = (id: string) => `${baseId}-panel-${id}`;

  const choose = (id: string | undefined) => {
    setEarlierIds(new Set(earlierIds).add(current.id));
    setChosenId(id);
  };

  function handleKeyDown(event: KeyboardEvent) {
    const next = positionAfter(event.key, position, tabs.length);
    if (next === undefined) return;
    event.preventDefault();
    choose(tabs[next]?.id);
    listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <div>
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        className={styles.tabs}
        onKeyDown={handleKeyDown}
      >
        {tabs.map(({ id, label: tabLabel }) => (
          <button
            key={id}
            id={tabId(id)}
            type="button"
            role="tab"
            className={styles.tab}
            aria-selected={id === current.id}
            aria-controls={id === current.id ? panelId(id) : undefined}
            tabIndex={id === current.id ? 0 : -1}
            onClick={() => choose(id)}
          >
            {tabLabel}
          </button>
        ))}
      </div>
      {tabs
        .filter(({ id }) => id === current.id || earlierIds.has(id))
        .map(({ id, content }) => (
          <div
            key={id}
            id={panelId(id)}
            role="tabpanel"
            aria-labelledby={tabId(id)}
            className={styles.panel}
            hidden={id !== current.id}
            tabIndex={0}
          >
            {content}
          </div>
        ))}
    </div>
  );
}

/** Where a key leads in a row of tabs, or nothing for keys that do something else. */
function positionAfter(key: string, position: number, count: number): number | undefined {
  switch (key) {
    case 'ArrowRight':
      return (position + 1) % count;
    case 'ArrowLeft':
      return (position - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return undefined;
  }
}
