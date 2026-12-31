import { canGiveReviews, type NamedRecord } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { usersQuery } from '../../api/users';
import { Loading } from '../../components/Loading';
import { LoadingFailed } from '../../components/LoadingFailed';
import type { FieldBinding } from '../../components/useForm';
import { ROLE_LABELS } from '../../lib/labels';
import { CheckboxesField, type CheckboxOption } from '../../components/CheckboxesField';

interface PeopleFieldProps extends FieldBinding {
  /** Who the rule names already. They can be people who can't review any more. */
  named: readonly NamedRecord[];
}

/** The people that a rule asks for reviews: everyone who can give one. */
export function PeopleField({ named, ...field }: PeopleFieldProps) {
  const {
    data: users,
    error,
    refetch,
  } = useQuery({
    ...usersQuery,
    // Shown here. An error page would take the whole form away, with all that is typed.
    throwOnError: false,
  });
  if (!users) {
    if (error) return <LoadingFailed error={error} onRetry={() => void refetch()} />;
    return <Loading label="Loading people" />;
  }

  const available = users.filter(canGiveReviews);
  const unavailable = named.filter(({ id }) => !available.some((user) => user.id === id));
  const options: CheckboxOption[] = [
    ...available.map(({ id, name, role }) => ({
      value: String(id),
      label: name,
      detail: ROLE_LABELS[role],
    })),
    // Still in the list, or nobody could see that they are chosen and take them out.
    ...unavailable.map(({ id, name }) => ({
      value: String(id),
      label: name,
      detail: "Can't review any more",
    })),
  ];

  return (
    <CheckboxesField
      {...field}
      label="People"
      hint="Nobody can review an application that they sent to review, so choose one person more than you need."
      options={options}
    />
  );
}
