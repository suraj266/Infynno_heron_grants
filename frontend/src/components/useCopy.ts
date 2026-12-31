import { useState } from 'react';
import { useToast } from './toastContext';

/**
 * Copies text for pasting it elsewhere, and says so. Browsers only offer the clipboard to pages
 * opened over HTTPS or on this computer, so people also need a way to select the text themselves.
 */
export function useCopy() {
  const showToast = useToast();
  const [couldNotCopy, setCouldNotCopy] = useState(false);

  async function copy(text: string, confirmation: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setCouldNotCopy(false);
      showToast(confirmation);
    } catch {
      setCouldNotCopy(true);
    }
  }

  return { copy, couldNotCopy };
}
