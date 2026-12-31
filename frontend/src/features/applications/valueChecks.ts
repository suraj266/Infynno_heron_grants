/** Compares what the system read from a PDF with what an application says now. */
import {
  APPLICATION_FIELDS,
  type ApplicationDetail,
  type ApplicationField,
  type ApplicationState,
  type ExtractedValue,
} from '@heron/shared';
import { confidenceLevel } from '../../lib/confidence';
import { formatValue } from './formatValue';

/** One value of an application, and how far it can be trusted. */
export interface ValueCheck {
  field: ApplicationField;
  /** Null if the value is missing. */
  text: string | null;
  /** Undefined if the PDF couldn't be read. */
  read: ExtractedValue | undefined;
  /** What was read, if a person has changed it since. Null if nothing was found at first. */
  original: string | null | undefined;
  /** Missing, or probably read wrongly, and nobody has corrected it yet. */
  needsAttention: boolean;
}

/** Later on, reviewers have already judged the application by its values. */
const STATES_FOR_CHECKING: readonly ApplicationState[] = ['submitted', 'eligibility'];

/** Every value of an application, in the order they are shown. */
export function checkValues(application: ApplicationDetail): ValueCheck[] {
  const isTimeToCheck = STATES_FOR_CHECKING.includes(application.state);

  return APPLICATION_FIELDS.map((field) => {
    const text = formatValue(field, application[field], application.round.currency);
    const read = application.extracted?.[field];
    const isCorrected = read !== undefined && read.value !== application[field];
    return {
      field,
      text,
      read,
      original: isCorrected
        ? formatValue(field, read.value, application.round.currency)
        : undefined,
      needsAttention: isTimeToCheck && (text === null || (!isCorrected && isDoubtful(read))),
    };
  });
}

function isDoubtful(read: ExtractedValue | undefined): boolean {
  return (
    read !== undefined && (confidenceLevel(read.confidence) === 'low' || read.warning !== null)
  );
}
