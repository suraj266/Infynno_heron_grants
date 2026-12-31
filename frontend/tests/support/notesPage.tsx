import { useQuery } from '@tanstack/react-query';
import { NotebookText } from 'lucide-react';
import { request } from '../../src/api/client';
import { PageHeader } from '../../src/components/PageHeader';
import type { Page } from '../../src/router';

/** A page that shows something only the signed-in person may see. */
export const notesPage: Page = {
  path: '/notes',
  title: 'Notes',
  icon: NotebookText,
  Component: function Notes() {
    const { data } = useQuery({
      queryKey: ['notes'],
      queryFn: () => request<{ text: string }>('GET', '/api/notes'),
    });
    return (
      <>
        <PageHeader title="Notes" />
        <p>{data?.text ?? 'Still loading'}</p>
      </>
    );
  },
};
