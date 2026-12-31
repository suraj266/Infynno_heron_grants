import { updateRuleSchema, type ReviewRule } from '@heron/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { rulesQuery, updateRuleMutation } from '../../api/rules';
import { Drawer } from '../../components/Drawer';
import { Form } from '../../components/Form';
import { useToast } from '../../components/toastContext';
import { useVersionedForm } from '../../components/useVersionedForm';
import { RuleFields } from './RuleFields';
import { toRuleBody, toRuleValues } from './ruleValues';

interface EditRuleDrawerProps {
  rule: ReviewRule;
  onClose: () => void;
}

/** Changes a review rule. */
export function EditRuleDrawer({ rule, onClose }: EditRuleDrawerProps) {
  const client = useQueryClient();
  const { mutateAsync: updateRule } = useMutation(updateRuleMutation);
  const showToast = useToast();
  // Reloading can bring another name, and the names of other applicants and people.
  const [shownRule, setShownRule] = useState(rule);
  const form = useVersionedForm({
    record: rule,
    toValues: toRuleValues,
    schema: updateRuleSchema,
    toBody: toRuleBody,
    onSubmit: async (body) => {
      const saved = await updateRule({ id: rule.id, ...body });
      showToast(`${saved.name} saved.`);
      onClose();
      return saved;
    },
    loadLatest: async () => {
      const rules = await client.fetchQuery(rulesQuery);
      const latest = rules.find(({ id }) => id === rule.id);
      if (latest) setShownRule(latest);
      return latest;
    },
  });

  return (
    <Drawer title={shownRule.name} size="wide" onClose={onClose}>
      <Form form={form} submitLabel="Save rule" busyLabel="Saving" onCancel={onClose}>
        <RuleFields form={form} rule={shownRule} />
      </Form>
    </Drawer>
  );
}
