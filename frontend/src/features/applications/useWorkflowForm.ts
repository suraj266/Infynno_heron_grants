import type { ApplicationDetail, WorkflowAction } from '@heron/shared';
import { useQueryClient } from '@tanstack/react-query';
import { applicationQuery } from '../../api/applications';
import { useToast } from '../../components/toastContext';
import type { FormOptions, FormValues } from '../../components/useForm';
import { useVersionedForm } from '../../components/useVersionedForm';

/** What every dialog for a step of the workflow gets. */
export interface WorkflowDialogProps {
  application: ApplicationDetail;
  /** Has to take the dialog off the page, because nothing was done. */
  onClose: () => void;
  /**
   * Has to take the dialog off the page too. The application isn't the same any more, so the
   * button that opened the dialog can be gone.
   */
  onDone: () => void;
}

interface WorkflowFormOptions<Values extends FormValues, Body> extends Pick<
  FormOptions<Values, Body>,
  'schema'
> {
  application: ApplicationDetail;
  action: WorkflowAction;
  /** What the fields start with. */
  toValues: (application: ApplicationDetail) => Values;
  /** Builds the request body from the fields. The version is added to it. */
  toBody?: (values: Values) => object;
  /** Sends the request, and returns the application as it is after the step. */
  send: (input: Body & { id: number }) => Promise<ApplicationDetail>;
  /** What to tell people when it is done. */
  describeResult: (application: ApplicationDetail) => string;
  onDone: () => void;
}

/** A form that takes one step with an application, such as declining it. */
export function useWorkflowForm<Values extends FormValues, Body extends object>({
  application,
  action,
  send,
  describeResult,
  onDone,
  ...options
}: WorkflowFormOptions<Values, Body>) {
  const { id } = application;
  const client = useQueryClient();
  const showToast = useToast();
  const hasFields = Object.keys(options.toValues(application)).length > 0;

  return useVersionedForm({
    ...options,
    record: application,
    onSubmit: async (body: Body) => {
      const changed = await send({ ...body, id });
      showToast(describeResult(changed));
      onDone();
      return changed;
    },
    loadLatest: async () => {
      const latest = await client.fetchQuery(applicationQuery(id));
      const isPossible = latest.actions.includes(action);
      if (!isPossible) showToast("This has already been done or isn't possible any more.");
      // With nothing to fill in, people should see what has changed before they decide again.
      if (!isPossible || !hasFields) onDone();
      return latest;
    },
  });
}
