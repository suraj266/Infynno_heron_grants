import { useState } from 'react';
import { useForm, type FormOptions, type FormValues } from './useForm';

interface VersionedFormOptions<Item, Values extends FormValues, Body> extends Pick<
  FormOptions<Values, Body>,
  'schema' | 'successMessage'
> {
  /** The record to change. Only what it holds when the form opens is used. */
  record: Item;
  /** What the fields show for a record. */
  toValues: (record: Item) => Values;
  /** Builds the request body from the fields. The version is added to it. */
  toBody?: (values: Values) => object;
  /** Sends the change, and returns the record as it was saved. */
  onSubmit: (body: Body) => Promise<Item>;
  /** Loads the record again. Undefined if it can't be found any more. */
  loadLatest: () => Promise<Item | undefined>;
}

/**
 * A form that changes an existing record without undoing what others did to it.
 *
 * It sends the version that its fields were filled from. Lists are refreshed in the background, so
 * the version in the list can be newer than what the person is looking at, and sending that one
 * would overwrite a change they never saw.
 */
export function useVersionedForm<
  Item extends { version: number },
  Values extends FormValues,
  Body,
>({
  record,
  toValues,
  toBody = (values) => values,
  onSubmit,
  loadLatest,
  ...options
}: VersionedFormOptions<Item, Values, Body>) {
  const [version, setVersion] = useState(record.version);
  const form = useForm({
    ...options,
    initialValues: toValues(record),
    toBody: (values) => ({ ...toBody(values), version }),
    onSubmit: async (body: Body) => {
      const saved = await onSubmit(body);
      setVersion(saved.version);
    },
  });

  async function reload() {
    const latest = await loadLatest();
    if (!latest) return;
    setVersion(latest.version);
    form.reset(toValues(latest));
  }

  // Live updates have brought a newer version. Better to hear it now than after typing for a while.
  // Saving brings one as well, a moment before this form knows about it.
  const isOutdated = record.version > version && !form.isSubmitting;
  return {
    ...form,
    isOutdated,
    reload: form.isStale || isOutdated ? reload : undefined,
  };
}
