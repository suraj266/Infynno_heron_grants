import { signInSchema } from '@heron/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { Navigate, useLocation } from 'react-router';
import { sessionQuery, signInMutation } from '../../api/session';
import { Alert } from '../../components/Alert';
import { Brand } from '../../components/Brand';
import { Form } from '../../components/Form';
import { Loading } from '../../components/Loading';
import { PasswordField } from '../../components/PasswordField';
import { TextField } from '../../components/TextField';
import { useForm } from '../../components/useForm';
import { usePageTitle } from '../../lib/usePageTitle';
import { HeronScene } from './HeronScene';
import { returnPathFrom } from './returnAddress';
import styles from './SignInPage.module.css';

/** Asks for an email and password, then goes on to the page the person wanted. */
export function SignInPage() {
  usePageTitle('Sign in');
  const { search } = useLocation();
  const sessionEndedId = useId();
  const { data: session } = useQuery(sessionQuery);
  const { mutateAsync: signIn } = useMutation(signInMutation);
  const form = useForm({
    initialValues: { email: '', password: '' },
    schema: signInSchema,
    onSubmit: signIn,
  });

  if (session === undefined) return <Loading />;
  // Also how a successful sign-in ends: the session changes, and this page has done its job.
  if (session.status === 'signed_in') return <Navigate to={returnPathFrom(search)} replace />;
  const hasSessionEnded = session.status === 'expired';

  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <div className={styles.brand}>
          <Brand />
        </div>
        <div className={styles.card}>
          <h1 className={styles.title}>Sign in</h1>
          {hasSessionEnded && (
            <Alert tone="info" id={sessionEndedId}>
              Your session has ended. Sign in to go back to the page you were on.
            </Alert>
          )}
          <Form form={form} submitLabel="Sign in" busyLabel="Signing in">
            <TextField
              label="Email"
              type="email"
              autoComplete="username"
              autoFocus
              // Focus starts here, past the message, so a screen reader would skip it.
              describedBy={hasSessionEnded ? sessionEndedId : undefined}
              {...form.field('email')}
            />
            <PasswordField
              label="Password"
              autoComplete="current-password"
              {...form.field('password')}
            />
          </Form>
          <p className={styles.help}>
            No account, or forgotten your password? Ask an Admin in your organisation.
          </p>
        </div>
      </main>
      <HeronScene />
    </div>
  );
}
