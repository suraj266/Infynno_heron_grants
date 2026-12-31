import { useEffect } from 'react';

const APP_NAME = 'Heron Grants';

/**
 * Names the browser tab after the page. Screen readers also announce it. Without a title, it
 * leaves the tab to something else on the page.
 */
export function usePageTitle(title: string | undefined): void {
  useEffect(() => {
    if (title !== undefined) document.title = `${title} - ${APP_NAME}`;
  }, [title]);
}
