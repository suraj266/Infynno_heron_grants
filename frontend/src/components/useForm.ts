import { useState } from 'react';
import { ApiError, describeError, isStaleVersion } from '../api/errors';
import type { TextControlProps } from './Field';

/** The text in each field, by field name. */
export type FormValues = Record<string, string>;

/** The part of a Zod schema that a form needs. */
interface FormSchema<Body> {
  safeParse(value: unknown): { success: true; data: Body } | { success: false; error: SchemaError };
}

interface SchemaError {
  issues: readonly { path: readonly PropertyKey[]; message: string }[];
}

/** What a form is made from. */
export interface FormOptions<Values extends FormValues, Body> {
  /**
   * One entry for each field. A field is named after its path in the request body, such as
   * `password.next`, because that is how both the schema and the API say which value is wrong.
   */
  initialValues: Values;
  /** The same schema the API uses, so most mistakes are found before anything is sent. */
  schema: FormSchema<Body>;
  /** Builds the request body from the fields. Not needed when the two look the same. */
  toBody?: (values: Values) => unknown;
  /** Sends the request. The form shows whatever error it rejects with. */
  onSubmit: (body: Body) => Promise<unknown>;
  /** Shown and announced after a successful submit, for as long as nothing is changed. */
  successMessage?: string;
  /**
   * Empties the fields after a successful submit, which passwords need. What was typed while the
   * request was on its way stays, because it wasn't sent.
   */
  clearsOnSuccess?: boolean;
}

/** What a field gets from its form. Spread it on `TextField`, `SelectField` and the like. */
export type FieldBinding = Omit<TextControlProps, 'label' | 'hint'>;

/** What `Form` needs to know. */
export interface FormState {
  isSubmitting: boolean;
  /** Whether the fields hold anything that isn't saved. */
  hasChanges: boolean;
  /** A problem that doesn't belong to any one field. */
  error: string | undefined;
  successMessage: string | undefined;
  /** Goes up each time a submit is refused, which is when focus moves to the first wrong field. */
  refusals: number;
  submit: () => Promise<void>;
  /** Someone else has saved a newer version while this form was open. */
  isOutdated?: boolean;
  /**
   * Fills the fields with that newer version. Only there when there is one, and only for forms made
   * with `useVersionedForm`.
   */
  reload?: () => Promise<void>;
}

interface Problems {
  /** The message for each wrong field, by field name. */
  fields: Record<string, string>;
  form?: string;
  /** Someone else has changed the record since it was loaded. */
  isStale?: boolean;
}

const NO_PROBLEMS: Problems = { fields: {} };

/**
 * Keeps a form's values, and joins the two places that check them: the shared schema before
 * sending, and the API after it. Both kinds of error end up at the field they are about.
 */
export function useForm<Values extends FormValues, Body>({
  initialValues,
  schema,
  toBody = (values) => values,
  onSubmit,
  successMessage,
  clearsOnSuccess = false,
}: FormOptions<Values, Body>) {
  const [values, setValues] = useState(initialValues);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [refusals, setRefusals] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // The very object that was in the fields after the last success. Every edit makes a new one, so
  // the form never says "saved" next to a value that wasn't sent.
  const [savedValues, setSavedValues] = useState<Values>();
  // What the fields held when the form was opened or last saved, to tell what would be lost.
  const [startValues, setStartValues] = useState(initialValues);

  function refuse(found: Problems) {
    setProblems(found);
    setRefusals((count) => count + 1);
  }

  async function submit() {
    // A second press while the first is on its way would do everything twice.
    if (isSubmitting) return;
    setProblems(NO_PROBLEMS);
    setSavedValues(undefined);

    const parsed = schema.safeParse(toBody(values));
    if (!parsed.success) {
      refuse(problemsAt(messagesByPath(parsed.error), values));
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit(parsed.data);
      const nextValues = clearsOnSuccess ? initialValues : values;
      setValues((current) => (current === values ? nextValues : current));
      setSavedValues(nextValues);
      setStartValues(nextValues);
    } catch (error) {
      refuse(problemsFrom(error, values));
    } finally {
      setIsSubmitting(false);
    }
  }

  /** Starts again with other values, as if the form had just been opened. */
  function reset(nextValues: Values) {
    setValues(nextValues);
    setStartValues(nextValues);
    setProblems(NO_PROBLEMS);
    setSavedValues(undefined);
  }

  /** Connects one field to the form. */
  function field(name: keyof Values & string): FieldBinding {
    return {
      name,
      value: values[name] ?? '',
      error: problems.fields[name],
      onChange: (value) => {
        setValues((current) => ({ ...current, [name]: value }));
        setProblems(({ fields: { [name]: _fixed, ...fields } }) => ({ fields }));
      },
    };
  }

  /** Changes several fields at once. They can also be new or go away, such as a row of fields. */
  function change(update: (current: Values) => Values) {
    setValues(update);
    // Messages are kept by the name of the field, which can now belong to another row.
    setProblems(NO_PROBLEMS);
  }

  const state: FormState = {
    isSubmitting,
    hasChanges: Object.keys({ ...startValues, ...values }).some(
      (name) => values[name] !== startValues[name],
    ),
    error: problems.form,
    successMessage: values === savedValues ? successMessage : undefined,
    refusals,
    submit,
  };
  return {
    ...state,
    isStale: problems.isStale ?? false,
    values,
    field,
    change,
    reset,
  };
}

/** The first message for each path, because one is enough to act on. */
function messagesByPath({ issues }: SchemaError): Record<string, string> {
  const messages: Record<string, string> = {};
  for (const { path, message } of issues) messages[path.join('.')] ??= message;
  return messages;
}

function problemsFrom(error: unknown, values: FormValues): Problems {
  const messages = error instanceof ApiError ? error.fieldErrors : {};
  return Object.keys(messages).length > 0
    ? problemsAt(messages, values)
    : { fields: {}, form: describeError(error), isStale: isStaleVersion(error) };
}

/** Puts each message at its field, or above the button when the form has no such field. */
function problemsAt(messages: Record<string, string>, values: FormValues): Problems {
  const fields: Record<string, string> = {};
  const elsewhere: string[] = [];
  for (const [path, message] of Object.entries(messages)) {
    const name = fieldAt(path, values);
    if (name === undefined) elsewhere.push(message);
    else fields[name] ??= message;
  }
  return { fields, form: elsewhere.join(' ') || undefined };
}

/**
 * The field that holds the value at a path in the request body. A field can hold a whole list, so
 * a message about `userIds.2` belongs to the field `userIds`.
 */
function fieldAt(path: string, values: FormValues): string | undefined {
  const parts = path.split('.');
  while (parts.length > 0 && !Object.hasOwn(values, parts.join('.'))) parts.pop();
  return parts.length > 0 ? parts.join('.') : undefined;
}
