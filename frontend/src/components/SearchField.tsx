import { Search, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { MAX_SEARCH_LENGTH, useSearchOnPause } from '../lib/useSearchOnPause';
import { ControlGroup } from './ControlGroup';
import { Field } from './Field';
import { IconButton } from './IconButton';
import styles from './SearchField.module.css';

interface SearchFieldProps {
  /** For screen readers. Others see the placeholder. */
  label: string;
  placeholder?: string;
  /** What is being searched for now. */
  value: string;
  /** Called with the new text after a pause in typing, or at once on Enter and when cleared. */
  onSearch: (text: string) => void;
}

/** A search that starts by itself, without a button. */
export function SearchField({ label, placeholder, value, onSearch }: SearchFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(value);
  const [previousValue, setPreviousValue] = useState(value);
  const [ownSearch, setOwnSearch] = useState(value);

  if (value !== previousValue) {
    setPreviousValue(value);
    // A value from elsewhere, such as the browser's back button, replaces the text. A search from
    // here doesn't, because the person may have typed on since.
    if (value !== ownSearch) {
      setText(value);
      // Or a value that comes back later would still count as the search from here.
      setOwnSearch(value);
    }
  }

  function search(typed: string) {
    setOwnSearch(typed);
    onSearch(typed);
  }
  useSearchOnPause(text.trim(), value, search);

  function clear() {
    setText('');
    search('');
    inputRef.current?.focus();
  }

  return (
    <Field label={label} isLabelHidden>
      {(control) => (
        <ControlGroup
          before={<Search />}
          after={text !== '' && <IconButton icon={X} label="Clear search" onClick={clear} />}
        >
          <input
            {...control}
            ref={inputRef}
            className={`${control.className} ${styles.input}`}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={MAX_SEARCH_LENGTH}
            placeholder={placeholder}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') search(text.trim());
            }}
          />
        </ControlGroup>
      )}
    </Field>
  );
}
