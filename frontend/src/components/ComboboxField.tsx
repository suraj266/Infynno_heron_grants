import { Check, Search, X } from 'lucide-react';
import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react';
import { flushSync } from 'react-dom';
import { MAX_SEARCH_LENGTH, useSearchOnPause } from '../lib/useSearchOnPause';
import styles from './ComboboxField.module.css';
import { ControlGroup } from './ControlGroup';
import { Field, type FieldProps } from './Field';
import { IconButton } from './IconButton';
import { Spinner } from './Spinner';

/** One record to choose, such as an applicant. */
export interface ComboboxOption {
  id: number;
  label: string;
  /** What tells it apart from others with a similar name, such as its type. */
  detail?: string;
}

interface ComboboxFieldProps extends FieldProps {
  /** The chosen record, or null. */
  value: ComboboxOption | null;
  onChange: (option: ComboboxOption | null) => void;
  /**
   * What the list starts with while nothing is chosen, such as a name that was read from a
   * document. The first `options` have to belong to it.
   */
  initialSearch?: string;
  /**
   * Called with the typed text after a pause, and when the list opens and needs other options than
   * before. Empty text asks for the start of the list.
   */
  onSearch: (text: string) => void;
  /** The records that match the last search. */
  options: readonly ComboboxOption[];
  /** While true, `options` still belong to an earlier search. */
  isLoading: boolean;
  /** Why the last search failed. Opening the list again is how people try once more. */
  searchError?: string;
  placeholder?: string;
  /** For moving focus here after something beside the field has filled it in. */
  ref?: Ref<{ focus: () => void }>;
}

/**
 * Chooses one record from a list that is too long to show, by typing a part of its name.
 *
 * Follows the ARIA combobox pattern: focus stays in the text field, the arrow keys move through
 * the list below it, Enter chooses, and Escape closes the list and keeps the earlier choice.
 */
export function ComboboxField({
  value,
  onChange,
  initialSearch = '',
  onSearch,
  options,
  isLoading,
  searchError,
  placeholder,
  ref,
  ...field
}: ComboboxFieldProps) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  // What was typed since the list opened. Before that, the field shows the chosen record.
  const [typed, setTyped] = useState<string>();
  const startText = value ? '' : initialSearch.trim();
  const [searched, setSearched] = useState(startText);
  // Undefined until someone moves through the list, which starts at the chosen record.
  const [movedTo, setMovedTo] = useState<number>();
  const chosenIndex = options.findIndex(({ id }) => id === value?.id);
  const activeIndex = movedTo ?? Math.max(chosenIndex, 0);

  const query = typed?.trim() ?? startText;
  const isSearching = isLoading || query !== searched;
  const activeOption = options[activeIndex];
  const optionId = (option: ComboboxOption) => `${listId}-${option.id}`;
  const activeId = isOpen && !isSearching && activeOption ? optionId(activeOption) : undefined;

  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }));

  // Not while the list is closed. What is beside the field can depend on the last search, and
  // would then change under the hands of someone who has just moved there.
  useSearchOnPause(isOpen ? query : searched, searched, search);

  function search(text: string) {
    setSearched(text);
    onSearch(text);
  }

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function open() {
    if (isOpen) return;
    // At once, because the text has to be in the field before it can be selected.
    flushSync(() => {
      setIsOpen(true);
      if (startText !== '') setTyped(startText);
      setMovedTo(undefined);
      if (startText !== searched || searchError !== undefined) search(startText);
    });
    // The next letter then replaces the text instead of adding to it.
    inputRef.current?.select();
  }

  function close() {
    setIsOpen(false);
    setTyped(undefined);
  }

  function choose(option: ComboboxOption | null) {
    onChange(option);
    close();
  }

  function handleType(text: string) {
    setTyped(text);
    setIsOpen(true);
    setMovedTo(0);
    // Someone who empties the field means "nobody", and not "keep the earlier choice".
    if (text === '' && value) onChange(null);
  }

  function handleKeyDown(event: KeyboardEvent) {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault();
        if (isOpen) moveBy(event.key === 'ArrowDown' ? 1 : -1);
        else open();
        break;
      case 'Enter':
        // With the list open, Enter chooses. It would otherwise also submit the form.
        if (!isOpen) break;
        event.preventDefault();
        // Not while searching: the person hasn't seen yet what they would get.
        if (!isSearching && activeOption) choose(activeOption);
        break;
      case 'Escape':
        // Only the list closes, and not the dialog that the field may be in.
        if (!isOpen) break;
        event.preventDefault();
        close();
        break;
    }
  }

  /** Moves through the list. After the last option comes the first again. */
  function moveBy(step: 1 | -1) {
    if (options.length > 0) setMovedTo((activeIndex + step + options.length) % options.length);
  }

  return (
    <Field {...field}>
      {(control) => (
        <div className={styles.combobox}>
          <ControlGroup
            before={<Search />}
            after={
              value && (
                <IconButton
                  icon={X}
                  label={`Clear ${field.label.toLowerCase()}`}
                  onClick={() => {
                    choose(null);
                    inputRef.current?.focus();
                  }}
                />
              )
            }
          >
            <input
              {...control}
              ref={inputRef}
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={isOpen}
              aria-controls={isOpen ? listId : undefined}
              aria-activedescendant={activeId}
              autoComplete="off"
              spellCheck={false}
              maxLength={MAX_SEARCH_LENGTH}
              placeholder={placeholder}
              value={typed ?? value?.label ?? ''}
              onChange={(event) => handleType(event.target.value)}
              onKeyDown={handleKeyDown}
              onClick={open}
              // The next letter then replaces the chosen name instead of adding to it.
              onFocus={(event) => event.target.select()}
              onBlur={close}
            />
          </ControlGroup>

          {isOpen && (
            // Keeps focus, and with it the list, while the mouse is used on it.
            <div className={styles.popup} onMouseDown={(event) => event.preventDefault()}>
              <ul
                id={listId}
                className={styles.options}
                role="listbox"
                aria-label={field.label}
                // The old options stay in view meanwhile, so that the list doesn't flicker.
                aria-busy={isSearching}
              >
                {options.map((option, index) => (
                  <li
                    key={option.id}
                    id={optionId(option)}
                    role="option"
                    aria-selected={option.id === value?.id}
                    className={styles.option}
                    data-active={optionId(option) === activeId}
                    onMouseMove={() => setMovedTo(index)}
                    onClick={() => choose(option)}
                  >
                    <span>
                      {option.label}{' '}
                      {option.detail && <span className={styles.detail}>{option.detail}</span>}
                    </span>
                    {option.id === value?.id && <Check className={styles.selected} />}
                  </li>
                ))}
              </ul>
              {options.length === 0 && (
                <p className={styles.message}>
                  {isSearching ? (
                    <>
                      <Spinner /> Searching
                    </>
                  ) : (
                    (searchError ?? describeNothing(query))
                  )}
                </p>
              )}
            </div>
          )}
          <span role="status" className="visually-hidden">
            {isOpen && describeResults(isSearching, options.length, searchError)}
          </span>
        </div>
      )}
    </Field>
  );
}

function describeNothing(query: string): string {
  return query === '' ? 'There is nothing to choose from yet' : `Nothing matches "${query}"`;
}

/** Tells screen readers what others see happen below the field. */
function describeResults(
  isSearching: boolean,
  count: number,
  searchError: string | undefined,
): string {
  if (isSearching) return 'Searching';
  if (count === 0) return searchError ?? 'Nothing found';
  return count === 1 ? '1 result' : `${count} results`;
}
