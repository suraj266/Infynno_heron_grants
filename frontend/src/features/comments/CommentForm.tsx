import { addCommentSchema, type NamedRecord } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { addCommentMutation } from '../../api/comments';
import { Form } from '../../components/Form';
import { useForm } from '../../components/useForm';
import { MentionField } from './MentionField';
import { findMentionedIds } from './mentions';

interface CommentFormProps {
  applicationId: number;
  mentionable: readonly NamedRecord[];
}

/** Writes a comment. Whoever it mentions gets an email. */
export function CommentForm({ applicationId, mentionable }: CommentFormProps) {
  const { mutateAsync: addComment } = useMutation(addCommentMutation);
  const form = useForm({
    initialValues: { body: '' },
    schema: addCommentSchema,
    toBody: ({ body }) => ({ body, mentionedUserIds: findMentionedIds(body, mentionable) }),
    onSubmit: (body) => addComment({ applicationId, ...body }),
    successMessage: 'Comment added.',
    clearsOnSuccess: true,
  });

  return (
    <Form form={form} submitLabel="Add comment" busyLabel="Adding">
      <MentionField
        label="Your comment"
        hint="Type @ to mention someone. They get an email. A comment can't be changed later."
        people={mentionable}
        {...form.field('body')}
      />
    </Form>
  );
}
