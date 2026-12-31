import { createRuleSchema } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { createRuleMutation } from '../../api/rules';
import { Drawer } from '../../components/Drawer';
import { Form } from '../../components/Form';
import { useToast } from '../../components/toastContext';
import { useForm } from '../../components/useForm';
import { RuleFields } from './RuleFields';
import { NEW_RULE_VALUES, toRuleBody } from './ruleValues';

/** Adds a review rule after the others. */
export function NewRuleDrawer({ onClose }: { onClose: () => void }) {
  const { mutateAsync: createRule } = useMutation(createRuleMutation);
  const showToast = useToast();
  const form = useForm({
    initialValues: NEW_RULE_VALUES,
    schema: createRuleSchema,
    toBody: toRuleBody,
    onSubmit: async (body) => {
      const { name } = await createRule(body);
      showToast(`${name} added. It is checked after the other rules.`);
      onClose();
    },
  });

  return (
    <Drawer title="New rule" size="wide" onClose={onClose}>
      <Form form={form} submitLabel="Add rule" busyLabel="Adding" onCancel={onClose}>
        <RuleFields form={form} />
      </Form>
    </Drawer>
  );
}
