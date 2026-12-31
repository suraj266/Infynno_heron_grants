import { X } from 'lucide-react';
import { useContext } from 'react';
import { IconButton } from './IconButton';
import { ModalContext } from './modalContext';

/** The button at the top of every dialog and drawer that closes it. */
export function CloseButton() {
  const modal = useContext(ModalContext);
  return <IconButton icon={X} label="Close" isBusy={modal?.isBusy} onClick={modal?.close} />;
}
