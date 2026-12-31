/** Every character that could end or change the quoted name in the header, or isn't ASCII. */
const NOT_SAFE_IN_QUOTES = /[^ -~]|["\\%]/gu;

/** `encodeURIComponent` leaves these as they are, but RFC 5987 doesn't allow them. */
const ALSO_ENCODED = /['()*]/g;

/** The Content-Disposition header for a file that the browser should show, not save. */
export function inlineDisposition(filename: string): string {
  return disposition('inline', filename);
}

/** The Content-Disposition header for a file that the browser should save. */
export function attachmentDisposition(filename: string): string {
  return disposition('attachment', filename);
}

/**
 * Names the file for when it is saved (RFC 6266). The name can come from whoever uploaded it. So
 * everything special in it is encoded or replaced, and it can't add headers of its own.
 */
function disposition(type: 'inline' | 'attachment', filename: string): string {
  // The second name is the real one. The first is for old programs that only know that form.
  const simpleName = filename.replace(NOT_SAFE_IN_QUOTES, '_');
  const encodedName = encodeURIComponent(filename).replace(
    ALSO_ENCODED,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${simpleName}"; filename*=UTF-8''${encodedName}`;
}
