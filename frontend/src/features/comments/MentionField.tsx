import type { NamedRecord } from '@heron/shared';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Avatar } from '../../components/Avatar';
// The list looks and moves like the one of any other field with suggestions.
import listStyles from '../../components/ComboboxField.module.css';
import { Field, type TextControlProps } from '../../components/Field';
import textStyles from '../../components/TextAreaField.module.css';
import styles from './MentionField.module.css';
import { findStartedMention, suggestPeople, type StartedMention } from './mentions';

interface MentionFieldProps extends TextControlProps {
  /** Whom the text can mention. */
  people: readonly NamedRecord[];
}

/**
 * Text of several lines that suggests names after an "@".
 *
 * Focus stays in the text. While there are suggestions, the arrow keys move through them, Enter or
 * Tab chooses one, and Escape closes the list. Without any, all keys do what they always do.
 */
export function MentionField({
  people,
  label,
  isLabelHidden,
  hint,
  error,
  value,
  onChange,
  ...textarea
}: MentionFieldProps) {
  const listId = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [started, setStarted] = useState<StartedMention>();
  const [activeIndex, setActiveIndex] = useState(0);
  const suggestions = started ? suggestPeople(people, started) : [];
  const active = suggestions[activeIndex];
  const optionId = (person: NamedRecord) => `${listId}-${person.id}`;

  /** Looks for a mention at the caret, after it has moved or something was typed. */
  function follow({ value: text, selectionStart, selectionEnd }: HTMLTextAreaElement) {
    const found =
      selectionStart === selectionEnd ? findStartedMention(text, selectionEnd) : undefined;
    if (found?.start === started?.start && found?.query === started?.query) return;
    setStarted(found);
    setActiveIndex(0);
  }

  function choose({ name }: NamedRecord) {
    if (!started) return;
    const before = `${value.slice(0, started.start)}@${name} `;
    // At once, because the caret can only be put behind text that is in the field already.
    flushSync(() => {
      onChange(before + value.slice(started.end).replace(/^ /, ''));
      setStarted(undefined);
    });
    textRef.current?.setSelectionRange(before.length, before.length);
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (!active) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActiveIndex((activeIndex + 1) % suggestions.length);
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActiveIndex((activeIndex - 1 + suggestions.length) % suggestions.length);
        break;
      case 'Enter':
      case 'Tab':
        event.preventDefault();
        choose(active);
        break;
      case 'Escape':
        // Only the list closes, and not the drawer around the field.
        event.preventDefault();
        setStarted(undefined);
        break;
    }
  }

  return (
    <Field label={label} isLabelHidden={isLabelHidden} hint={hint} error={error}>
      {(control) => (
        <div className={listStyles.combobox}>
          <textarea
            {...textarea}
            {...control}
            ref={textRef}
            className={`${control.className} ${textStyles.textarea}`}
            rows={3}
            value={value}
            aria-autocomplete="list"
            aria-controls={active ? listId : undefined}
            aria-activedescendant={active && optionId(active)}
            onChange={(event) => {
              onChange(event.target.value);
              follow(event.target);
            }}
            onSelect={(event) => follow(event.currentTarget)}
            onKeyDown={handleKeyDown}
            onBlur={() => setStarted(undefined)}
          />
          {active && (
            // Keeps focus in the text while the mouse is used on the list.
            <div className={listStyles.popup} onMouseDown={(event) => event.preventDefault()}>
              <ul
                id={listId}
                className={listStyles.options}
                role="listbox"
                aria-label="People to mention"
              >
                {suggestions.map((person, index) => (
                  <li
                    key={person.id}
                    id={optionId(person)}
                    role="option"
                    aria-selected={person === active}
                    className={listStyles.option}
                    data-active={person === active}
                    onMouseMove={() => setActiveIndex(index)}
                    onClick={() => choose(person)}
                  >
                    <span className={styles.person}>
                      <Avatar name={person.name} />
                      {person.name}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <span role="status" className="visually-hidden">
            {active && describeSuggestions(suggestions.length)}
          </span>
        </div>
      )}
    </Field>
  );
}

/** Tells screen readers what others see appear below the text. */
function describeSuggestions(count: number): string {
  return count === 1 ? '1 person to mention' : `${count} people to mention`;
}
