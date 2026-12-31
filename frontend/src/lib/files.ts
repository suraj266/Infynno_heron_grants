const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * BYTES_PER_KB;

/** A file size for people, such as "1.2 MB". One MB is 1024 KB, as in the upload limit. */
export function formatFileSize(bytes: number): string {
  if (bytes < BYTES_PER_KB) return bytes === 1 ? '1 byte' : `${bytes} bytes`;
  // Rounding must not turn a file just below 1 MB into "1024 KB".
  const kilobytes = Math.round(bytes / BYTES_PER_KB);
  if (kilobytes < BYTES_PER_KB) return `${kilobytes} KB`;
  const megabytes = (bytes / BYTES_PER_MB).toFixed(1);
  return `${megabytes.replace('.0', '')} MB`;
}
