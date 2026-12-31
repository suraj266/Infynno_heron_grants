import type { ReviewRule } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { rulesQuery } from '../../api/rules';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { PageHeader } from '../../components/PageHeader';
import { EditRuleDrawer } from './EditRuleDrawer';
import { NewRuleDrawer } from './NewRuleDrawer';
import { RuleList } from './RuleList';

/** The review rules in the order in which they are checked. Admins decide here who reviews what. */
export function RulesPage() {
  const { data: rules } = useQuery(rulesQuery);
  const [opened, setOpened] = useState<ReviewRule | 'new'>();
  const close = () => setOpened(undefined);

  return (
    <>
      <PageHeader
        title="Review rules"
        description="When an application is sent to review, the rules are checked from top to bottom and the first match decides. The rules below it aren't looked at any more. Changes only count for applications that are sent to review later."
        actions={
          <Button icon={Plus} onClick={() => setOpened('new')}>
            New rule
          </Button>
        }
      />
      {rules ? <RuleList rules={rules} onEdit={setOpened} /> : <Loading />}

      {opened === 'new' && <NewRuleDrawer onClose={close} />}
      {opened !== undefined && opened !== 'new' && <EditRuleDrawer rule={opened} onClose={close} />}
    </>
  );
}
