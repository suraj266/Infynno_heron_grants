import type { ReactNode } from 'react';
import { PageHeader } from './PageHeader';

interface MessagePageProps {
  title: string;
  /** Why the person sees this instead of a page, and what they can do. */
  explanation: string;
  /** The way forward: a button or a link. */
  action: ReactNode;
}

/** A page that has only something to say, such as "Page not found". */
export function MessagePage({ title, explanation, action }: MessagePageProps) {
  return (
    <>
      <PageHeader title={title} description={explanation} />
      {action}
    </>
  );
}
