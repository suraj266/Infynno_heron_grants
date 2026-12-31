import { FileUp } from 'lucide-react';
import { ButtonLink } from '../../components/ButtonLink';
import { can, useCurrentUser } from '../auth/currentUser';
import { APPLICATIONS_PATH, UPLOAD_PATH, useListLocation } from './listAddress';

/** Leads to the upload, for everyone who may do that. Over the list, the list stays as it is. */
export function UploadLink() {
  const user = useCurrentUser();
  const { pathname, search, state } = useListLocation();
  if (!can(user, 'applications.upload')) return null;

  const isOverList = pathname.startsWith(APPLICATIONS_PATH);
  return (
    <ButtonLink
      to={isOverList ? `${UPLOAD_PATH}${search}` : UPLOAD_PATH}
      state={isOverList ? state : undefined}
      icon={FileUp}
    >
      Upload application
    </ButtonLink>
  );
}
