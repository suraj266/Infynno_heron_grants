import { PageHeader } from '../../components/PageHeader';
import { Panel } from '../../components/Panel';
import { DeclareConflict } from './DeclareConflict';
import { OwnConflicts } from './OwnConflicts';

/** Where people who review say which applicants they are too close to. Only about themselves. */
export function ConflictsPage() {
  return (
    <>
      <PageHeader
        title="Conflicts of interest"
        description="You have a conflict of interest when you are close to an applicant, such as through family, work or money. Declare it here, and you won't see or review their applications."
      />
      <Panel
        title="Declare a conflict"
        description="Reviews of this applicant that you have started or submitted stop counting."
      >
        <DeclareConflict />
      </Panel>
      <Panel title="Your conflicts" description="Only you can declare or remove these.">
        <OwnConflicts />
      </Panel>
    </>
  );
}
